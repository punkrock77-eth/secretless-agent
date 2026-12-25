//! Pure logic for the Secretless Agent contract: provider registry, input
//! validation, request building and response parsing. No host calls live
//! here, so everything is unit-testable natively with `cargo test`.
//!
//! Adapted in shape from Terminal-3/agent-vault-starter (Apache-2.0).

extern crate alloc;

use alloc::format;
use alloc::string::{String, ToString};
use alloc::vec::Vec;

use serde::Deserialize;
use serde_json::{json, Value};

/// Tail of the private KV map holding sealed keys: `z:<tid>:keys`.
/// Create it before first use, read/write for this contract only.
pub const KEYS_MAP_TAIL: &str = "keys";

pub const MAX_PROMPT_CHARS: usize = 8_000;
pub const MAX_KEY_CHARS: usize = 512;
pub const MIN_KEY_CHARS: usize = 8;

/// One allowlisted upstream provider. The host list here must stay in sync
/// with `allowed_hosts` in the user's delegation grant and with
/// `src/providers.ts` in the TypeScript client.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Provider {
    pub id: &'static str,
    pub host: &'static str,
    pub path: &'static str,
    pub default_model: &'static str,
}

pub const PROVIDERS: &[Provider] = &[
    Provider {
        id: "groq",
        host: "api.groq.com",
        path: "/openai/v1/chat/completions",
        default_model: "llama-3.3-70b-versatile",
    },
    Provider {
        id: "openrouter",
        host: "openrouter.ai",
        path: "/api/v1/chat/completions",
        default_model: "openai/gpt-4o-mini",
    },
    Provider {
        id: "openai",
        host: "api.openai.com",
        path: "/v1/chat/completions",
        default_model: "gpt-4o-mini",
    },
];

pub fn provider(id: &str) -> Option<Provider> {
    PROVIDERS.iter().copied().find(|p| p.id == id)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentError {
    InvalidInput(String),
    NoKey(String),
    DelegatedRefused(&'static str),
    NoSubject,
    ProviderError { status: u16 },
    BadProviderResponse,
}

impl core::fmt::Display for AgentError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            AgentError::InvalidInput(m) => write!(f, "invalid input: {m}"),
            AgentError::NoKey(p) => write!(f, "no sealed key for provider {p}"),
            AgentError::DelegatedRefused(op) => {
                write!(f, "{op} is refused on a delegated call")
            }
            AgentError::NoSubject => write!(f, "no subject DID on this call"),
            // Status only: a provider error body must never be echoed back,
            // it can contain request echoes.
            AgentError::ProviderError { status } => {
                write!(f, "provider returned HTTP {status}")
            }
            AgentError::BadProviderResponse => write!(f, "unparseable provider response"),
        }
    }
}

/// KV key for one user's sealed key for one provider.
pub fn key_entry(subject_did: &[u8], provider_id: &str) -> Vec<u8> {
    format!("{}:{}", hex::encode(subject_did), provider_id).into_bytes()
}

/// Key-management operations are self-only: an agent acting on a user's
/// behalf may use a key, never plant, replace or delete one.
pub fn self_only_subject(
    calling_user_did: Option<&[u8]>,
    is_delegated: bool,
    op: &'static str,
) -> Result<Vec<u8>, AgentError> {
    if is_delegated {
        return Err(AgentError::DelegatedRefused(op));
    }
    calling_user_did.map(|d| d.to_vec()).ok_or(AgentError::NoSubject)
}

pub fn subject(calling_user_did: Option<&[u8]>) -> Result<Vec<u8>, AgentError> {
    calling_user_did.map(|d| d.to_vec()).ok_or(AgentError::NoSubject)
}

#[derive(Debug, Deserialize)]
pub struct StoreKeyInput {
    pub provider: String,
    pub api_key: String,
}

#[derive(Debug, Deserialize)]
pub struct ActInput {
    pub provider: String,
    pub prompt: String,
    #[serde(default)]
    pub model: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ProviderInput {
    pub provider: String,
}

fn parse<T: for<'de> Deserialize<'de>>(bytes: &[u8]) -> Result<T, AgentError> {
    serde_json::from_slice(bytes)
        .map_err(|e| AgentError::InvalidInput(format!("bad JSON: {e}")))
}

pub fn validate_api_key(key: &str) -> Result<(), AgentError> {
    let n = key.chars().count();
    if !(MIN_KEY_CHARS..=MAX_KEY_CHARS).contains(&n) {
        return Err(AgentError::InvalidInput(format!(
            "api_key must be {MIN_KEY_CHARS}..={MAX_KEY_CHARS} characters"
        )));
    }
    if key.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(AgentError::InvalidInput(
            "api_key must not contain whitespace or control characters".to_string(),
        ));
    }
    Ok(())
}

pub fn parse_store_key(bytes: &[u8]) -> Result<(Provider, String), AgentError> {
    let input: StoreKeyInput = parse(bytes)?;
    let p = provider(&input.provider)
        .ok_or_else(|| AgentError::InvalidInput(format!("unknown provider {}", input.provider)))?;
    validate_api_key(&input.api_key)?;
    Ok((p, input.api_key))
}

pub fn parse_provider(bytes: &[u8]) -> Result<Provider, AgentError> {
    let input: ProviderInput = parse(bytes)?;
    provider(&input.provider)
        .ok_or_else(|| AgentError::InvalidInput(format!("unknown provider {}", input.provider)))
}

pub fn validate_model(model: &str) -> Result<(), AgentError> {
    let ok = !model.is_empty()
        && model.len() <= 128
        && model
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | ':'));
    if ok {
        Ok(())
    } else {
        Err(AgentError::InvalidInput("bad model name".to_string()))
    }
}

pub fn parse_act(bytes: &[u8]) -> Result<(Provider, String, String), AgentError> {
    let input: ActInput = parse(bytes)?;
    let p = provider(&input.provider)
        .ok_or_else(|| AgentError::InvalidInput(format!("unknown provider {}", input.provider)))?;
    let prompt = input.prompt.trim().to_string();
    if prompt.is_empty() || prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err(AgentError::InvalidInput(format!(
            "prompt must be 1..={MAX_PROMPT_CHARS} characters"
        )));
    }
    let model = input.model.unwrap_or_else(|| p.default_model.to_string());
    validate_model(&model)?;
    Ok((p, prompt, model))
}

/// OpenAI-compatible chat-completions request body. The sealed key is NOT
/// part of the body; it goes in the Authorization header built in lib.rs,
/// inside the enclave, at dispatch time.
pub fn build_request_body(model: &str, prompt: &str) -> Vec<u8> {
    let body = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": "You are a helpful assistant acting through Secretless Agent. Keep answers concise." },
            { "role": "user", "content": prompt }
        ],
        "max_tokens": 2048
    });
    serde_json::to_vec(&body).expect("static JSON shape serializes")
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActAnswer {
    pub answer: String,
    pub model: String,
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
}

/// Extract only the answer text and token counts from a provider response.
/// Everything else (ids, fingerprints, echoed fields) is dropped here, in
/// the enclave, before anything reaches the agent.
pub fn parse_provider_response(status: u16, payload: &[u8]) -> Result<ActAnswer, AgentError> {
    if status != 200 {
        return Err(AgentError::ProviderError { status });
    }
    let v: Value = serde_json::from_slice(payload).map_err(|_| AgentError::BadProviderResponse)?;
    let answer = v
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .ok_or(AgentError::BadProviderResponse)?
        .to_string();
    let model = v
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let prompt_tokens = v.pointer("/usage/prompt_tokens").and_then(Value::as_u64);
    let completion_tokens = v.pointer("/usage/completion_tokens").and_then(Value::as_u64);
    Ok(ActAnswer {
        answer,
        model,
        prompt_tokens,
        completion_tokens,
    })
}

/// Last-resort guard: if a provider ever echoes the key back in its answer
/// text, refuse to return it. Cheap insurance for the core promise.
pub fn answer_is_clean(answer: &str, sealed_key: &str) -> bool {
    sealed_key.len() < MIN_KEY_CHARS || !answer.contains(sealed_key)
}
