const $ = (id) => document.getElementById(id);

async function api(path, body) {
  const res = await fetch(path, body ? {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  } : undefined);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function refresh() {
  const [status, analytics] = await Promise.all([api("/api/status"), api("/api/analytics")]);
  const sealed = Object.entries(status.providers || {})
    .filter(([, v]) => v).map(([k]) => k);
  $("keyStatus").textContent = sealed.length
    ? `Sealed in the enclave: ${sealed.join(", ")}. The agent can use ${sealed.length === 1 ? "it" : "them"}, never see ${sealed.length === 1 ? "it" : "them"}.`
    : "No key sealed yet.";
  const t = analytics.traction || analytics.activity || {};
  const credits = analytics.credits;
  $("traction").innerHTML = [
    [t.uniqueUsers ?? 0, "unique DIDs"],
    [t.totalActions ?? 0, "protected actions"],
    [t.keysSealed ?? 0, "keys sealed"],
    [credits ? credits.invocationCharges : (t.creditsConsumed ?? 0), "T3 credits consumed"],
  ].map(([n, label]) => `<div><b>${n}</b><span>${label}</span></div>`).join("");
  const audit = analytics.audit || [];
  $("audit").innerHTML = audit.slice(0, 10).map((e) =>
    `<li>#${e.seq} ${e.op}${e.provider ? ` · ${e.provider}` : ""} · ${e.outcome} · agent ${e.actor} for ${e.onBehalfOf}</li>`
  ).join("") || "<li>No actions yet.</li>";
}

async function init() {
  const meta = await api("/api/meta");
  $("provider").innerHTML = meta.providers
    .map((p) => `<option value="${p.id}">${p.label} (${p.defaultModel})</option>`).join("");
  const mode = $("mode");
  if (meta.live) {
    mode.textContent = `LIVE on Terminal 3 ${meta.env}`;
    mode.classList.add("live");
  } else {
    mode.textContent = "DEMO MODE — simulated enclave, no real key leaves this page. Live mode needs the claimed T3N key.";
  }
  await refresh();
}

$("storeBtn").onclick = async () => {
  try {
    await api("/api/store-key", { provider: $("provider").value, api_key: $("apiKey").value });
    $("apiKey").value = "";
    await refresh();
  } catch (e) { $("keyStatus").textContent = e.message; }
};

$("forgetBtn").onclick = async () => {
  try {
    await api("/api/forget-key", { provider: $("provider").value });
    await refresh();
  } catch (e) { $("keyStatus").textContent = e.message; }
};

$("actBtn").onclick = async () => {
  const box = $("answer");
  box.hidden = false;
  box.textContent = "Agent is asking through the enclave…";
  try {
    const r = await api("/api/act", { provider: $("provider").value, prompt: $("prompt").value });
    box.innerHTML = "";
    const text = document.createElement("div");
    text.textContent = r.answer;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${r.provider} · ${r.model} · key seen by agent: ${r.key_seen_by_agent}${r.demo ? " · demo mode" : ""}`;
    box.append(text, meta);
    await refresh();
  } catch (e) { box.textContent = e.message; }
};

init().catch((e) => { $("mode").textContent = e.message; });
