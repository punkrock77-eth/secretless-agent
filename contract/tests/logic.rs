use secretless_agent_contract::logic::*;

#[test]
fn providers_are_known_and_hosts_unique() {
    assert_eq!(provider("groq").unwrap().host, "api.groq.com");
    assert!(provider("nope").is_none());
    let mut hosts: Vec<_> = PROVIDERS.iter().map(|p| p.host).collect();
    hosts.sort();
    hosts.dedup();
    assert_eq!(hosts.len(), PROVIDERS.len());
}

#[test]
fn store_key_validates_provider_and_key() {
    let (p, k) = parse_store_key(br#"{"provider":"groq","api_key":"gsk_test123456"}"#).unwrap();
    assert_eq!(p.id, "groq");
    assert_eq!(k, "gsk_test123456");
    assert!(parse_store_key(br#"{"provider":"evil","api_key":"gsk_test123456"}"#).is_err());
    assert!(parse_store_key(br#"{"provider":"groq","api_key":"short"}"#).is_err());
    assert!(parse_store_key(br#"{"provider":"groq","api_key":"has space in it"}"#).is_err());
}

#[test]
fn key_management_is_self_only() {
    let did = [7u8; 20];
    assert!(self_only_subject(Some(&did), false, "store-key").is_ok());
    assert!(matches!(
        self_only_subject(Some(&did), true, "store-key"),
        Err(AgentError::DelegatedRefused("store-key"))
    ));
    assert!(matches!(
        self_only_subject(None, false, "forget-key"),
        Err(AgentError::NoSubject)
    ));
}

#[test]
fn act_input_defaults_model_and_caps_prompt() {
    let (p, prompt, model) =
        parse_act(br#"{"provider":"openai","prompt":"  hello  "}"#).unwrap();
    assert_eq!(p.id, "openai");
    assert_eq!(prompt, "hello");
    assert_eq!(model, "gpt-4o-mini");
    assert!(parse_act(br#"{"provider":"openai","prompt":""}"#).is_err());
    assert!(parse_act(br#"{"provider":"openai","prompt":"x","model":"bad model!"}"#).is_err());
}

#[test]
fn request_body_never_contains_a_key_field() {
    let body = String::from_utf8(build_request_body("m", "hi")).unwrap();
    assert!(body.contains("\"model\":\"m\""));
    assert!(!body.to_lowercase().contains("api_key"));
    assert!(!body.to_lowercase().contains("authorization"));
}

#[test]
fn provider_response_is_reduced_to_answer_and_usage() {
    let payload = br#"{"id":"chatcmpl-1","model":"llama-3.3-70b-versatile",
        "choices":[{"message":{"role":"assistant","content":"42"}}],
        "usage":{"prompt_tokens":10,"completion_tokens":1}}"#;
    let a = parse_provider_response(200, payload).unwrap();
    assert_eq!(a.answer, "42");
    assert_eq!(a.prompt_tokens, Some(10));
    assert_eq!(a.completion_tokens, Some(1));
}

#[test]
fn provider_errors_do_not_echo_the_body() {
    let err = parse_provider_response(401, br#"{"error":"key gsk_secret123 rejected"}"#)
        .unwrap_err()
        .to_string();
    assert_eq!(err, "provider returned HTTP 401");
    assert!(!err.contains("gsk_secret123"));
}

#[test]
fn echoed_key_in_answer_is_detected() {
    assert!(!answer_is_clean("your key is gsk_secret123 ok", "gsk_secret123"));
    assert!(answer_is_clean("a normal answer", "gsk_secret123"));
}

#[test]
fn key_entries_are_per_user_and_provider() {
    assert_ne!(key_entry(&[1u8; 20], "groq"), key_entry(&[2u8; 20], "groq"));
    assert_ne!(key_entry(&[1u8; 20], "groq"), key_entry(&[1u8; 20], "openai"));
}
