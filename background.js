// background.js
const TAB_CACHE = new Map();
const PING_TTL_MS = 1000 * 60 * 5;

function gatherOtherTabs(currentTabId) {
  const out = [];
  for (const [tabId, info] of TAB_CACHE.entries()) {
    if (tabId === currentTabId) continue;
    if (!info || (Date.now() - (info._ts || 0) > PING_TTL_MS)) continue;
    out.push({ tabId, url: info.summary.url, title: info.summary.title, incidentId: info.summary.incidentId, entities: info.summary.entities });
  }
  return out;
}

browser.runtime.onMessage.addListener(async (msg, sender) => {
  if (msg.type === "pagemeta:update") {
    const tabId = sender.tab ? sender.tab.id : null;
    if (!tabId) return;
    TAB_CACHE.set(tabId, { summary: msg.summary, _ts: Date.now() });
    return;
  }

  if (msg.type === "validate:ticket") {
    const { incidentId, ticketSample } = msg;
    const currentTabId = sender.tab ? sender.tab.id : null;
    if (!incidentId) return { conflicts: [] };

    const backendBase = "https://fønix.csis.dk";
    let incidentMeta = null;
    try {
      const r = await fetch(`${backendBase}/incident/${encodeURIComponent(incidentId)}`, { method: "GET", headers: { "Content-Type": "application/json" }, credentials: "include" });
      if (r.ok) incidentMeta = await r.json();
    } catch (e) { return { conflicts: [] }; }
    if (!incidentMeta || !incidentMeta.tenant_id) return { conflicts: [] };

    const otherContexts = gatherOtherTabs(currentTabId);
    if (otherContexts.length === 0) return { conflicts: [] };

    try {
      const r2 = await fetch(`${backendBase}/map-entities`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ incidentId, incidentTenant: incidentMeta.tenant_id, contexts: otherContexts })
      });
      if (!r2.ok) return { conflicts: [] };
      const mapResp = await r2.json();
      return { conflicts: mapResp.conflicts || [] };
    } catch (e) { return { conflicts: [] }; }
  }
});