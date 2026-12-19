//! `z:<tenant>:secretless` — an agent that uses your API keys without ever
//! seeing them. The user seals a provider key; a granted agent asks a
//! question; this contract reads the key inside the TEE, calls the
//! allowlisted provider, and returns only the answer.
//!
//! Map (create it before first use, read/write for this contract only):
//! - `keys`: `hex(subject DID):<provider>` → the sealed API key.
//!
//! Adapted from Terminal-3/agent-vault-starter (Apache-2.0); see ../NOTICE.

extern crate alloc;

pub mod logic;

#[cfg(target_arch = "wasm32")]
mod guest {
    use alloc::format;
    use alloc::string::{String, ToString};
    use alloc::vec;
    use alloc::vec::Vec;

    use serde_json::json;

    use super::logic::{self, AgentError};

    wit_bindgen::generate!({
        world: "secretless-agent",
        path: "wit",
        generate_all,
    });

    use exports::z::secretless_agent::contracts::{GenericInput, Guest};
    use host::interfaces::logging::AuditEvent;
    use host::interfaces::{http, kv_store, logging};
    use host::tenant::tenant_context;

    fn keys_map() -> String {
        format!(
            "z:{}:{}",
            hex::encode(tenant_context::tenant_did()),
            logic::KEYS_MAP_TAIL
        )
    }

    fn input(req: &GenericInput) -> Result<&[u8], String> {
        req.input
            .as_deref()
            .ok_or_else(|| AgentError::InvalidInput("missing input".to_string()).to_string())
    }

    fn reply(value: serde_json::Value) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&value).map_err(|e| e.to_string())
    }

    fn audit(action: &str, target: &str, outcome: &str) {
        // Best-effort: a failed audit write must not leak or block the call.
        // Never include a key, prompt, or answer in the event.
        let _ = logging::audit(&AuditEvent {
            action: action.to_string(),
            target: target.to_string(),
            outcome: outcome.to_string(),
            details: None,
        });
    }

    struct Component;

    impl Guest for Component {
        fn store_key(req: GenericInput) -> Result<Vec<u8>, String> {
            let subject = logic::self_only_subject(
                tenant_context::calling_user_did().as_deref(),
                tenant_context::is_delegated(),
                "store-key",
            )
            .map_err(|e| e.to_string())?;
            let (provider, api_key) = logic::parse_store_key(input(&req)?).map_err(|e| e.to_string())?;
            kv_store::put(
                &keys_map(),
                &logic::key_entry(&subject, provider.id),
                api_key.as_bytes(),
            )?;
            logging::info("store-key: provider key sealed")?;
            audit("secretless.store_key", provider.id, "success");
            reply(json!({
                "stored": true,
                "provider": provider.id,
                "custom": { "app": "secretless-agent", "op": "store-key", "provider": provider.id }
            }))
        }

        fn act(req: GenericInput) -> Result<Vec<u8>, String> {
            let subject = logic::subject(tenant_context::calling_user_did().as_deref())
                .map_err(|e| e.to_string())?;
            let (provider, prompt, model) =
                logic::parse_act(input(&req)?).map_err(|e| e.to_string())?;
            let sealed = kv_store::get(&keys_map(), &logic::key_entry(&subject, provider.id))?
                .ok_or_else(|| AgentError::NoKey(provider.id.to_string()).to_string())?;
            let api_key = String::from_utf8(sealed)
                .map_err(|_| "sealed key is not valid UTF-8".to_string())?;

            // The key exists in plaintext only here, inside the enclave,
            // for the duration of this call. It is never logged, never
            // returned, and the agent that asked never receives it.
            let response = http::call(&http::Request {
                method: http::Verb::Post,
                url: format!("https://{}{}", provider.host, provider.path),
                headers: Some(vec![
                    ("authorization".to_string(), format!("Bearer {api_key}")),
                    ("content-type".to_string(), "application/json".to_string()),
                ]),
                payload: Some(logic::build_request_body(&model, &prompt)),
            })
            .map_err(|e| {
                audit("secretless.act", provider.id, "error");
                e
            })?;

            let answer = logic::parse_provider_response(response.code, &response.payload)
                .map_err(|e| {
                    audit("secretless.act", provider.id, "error");
                    e.to_string()
                })?;
            if !logic::answer_is_clean(&answer.answer, &api_key) {
                audit("secretless.act", provider.id, "denied");
                return Err("provider response contained the sealed key; refused".to_string());
            }
            audit("secretless.act", provider.id, "success");
            reply(json!({
                "answer": answer.answer,
                "provider": provider.id,
                "model": answer.model,
                "usage": {
                    "prompt_tokens": answer.prompt_tokens,
                    "completion_tokens": answer.completion_tokens
                },
                "key_seen_by_agent": false,
                "custom": { "app": "secretless-agent", "op": "act", "provider": provider.id }
            }))
        }

        fn status(_req: GenericInput) -> Result<Vec<u8>, String> {
            let subject = logic::subject(tenant_context::calling_user_did().as_deref())
                .map_err(|e| e.to_string())?;
            let mut providers = serde_json::Map::new();
            for p in logic::PROVIDERS {
                let has = kv_store::get(&keys_map(), &logic::key_entry(&subject, p.id))?.is_some();
                providers.insert(p.id.to_string(), json!(has));
            }
            reply(json!({
                "providers": providers,
                "custom": { "app": "secretless-agent", "op": "status" }
            }))
        }

        fn forget_key(req: GenericInput) -> Result<Vec<u8>, String> {
            let subject = logic::self_only_subject(
                tenant_context::calling_user_did().as_deref(),
                tenant_context::is_delegated(),
                "forget-key",
            )
            .map_err(|e| e.to_string())?;
            let provider = logic::parse_provider(input(&req)?).map_err(|e| e.to_string())?;
            let deleted = kv_store::delete(&keys_map(), &logic::key_entry(&subject, provider.id))?;
            audit("secretless.forget_key", provider.id, "success");
            reply(json!({
                "deleted": deleted,
                "provider": provider.id,
                "custom": { "app": "secretless-agent", "op": "forget-key", "provider": provider.id }
            }))
        }
    }

    export!(Component);
}
