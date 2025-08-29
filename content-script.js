// content-script.js
(function () {
  const canonicalDomain = d => d.replace(/^www\./i, "").toLowerCase();
  const canonicalEmailDomain = e => (e.split("@")[1] || "").toLowerCase();

  const RE = {
    email: /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
    ipv4: /\b((25[0-5]|2[0-4]\d|1?\d{1,2})(\.(25[0-5]|2[0-4]\d|1?\d{1,2})){3})\b/g,
    uuid: /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b/g,
    hostname: /\b([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)\b/g,
    resourcegroup: /\b(resource(?:\s|-)?group[:\s]*([A-Za-z0-9\-_.]+)|\brg-[A-Za-z0-9\-_.]+\b)\b/ig,
    device: /\b([A-Za-z0-9\-_.]+-(?:device|host|vm|fw|firewall|router|switch|vm|db|svc)[A-Za-z0-9\-_.]*)\b/ig
  };

  function extractEntitiesFromText(text) {
    const out = { emails: [], domains: [], ips: [], uuids: [], hostnames: [], resourcegroups: [], deviceNames: [] };
    let m;
    if ((m = [...text.matchAll(RE.email)])) m.forEach(r => out.emails.push(r[1].toLowerCase()));
    if ((m = [...text.matchAll(RE.ipv4)])) m.forEach(r => out.ips.push(r[1]));
    if ((m = [...text.matchAll(RE.uuid)])) m.forEach(r => out.uuids.push(r[0].toLowerCase()));
    if ((m = [...text.matchAll(RE.hostname)])) m.forEach(r => { 
      const d = canonicalDomain(r[1]); 
      if (!out.domains.includes(d) && !out.emails.some(e => canonicalEmailDomain(e) === d)) out.domains.push(d); 
      out.hostnames.push(r[1].toLowerCase());
    });
    if ((m = [...text.matchAll(RE.resourcegroup)])) m.forEach(r => {
      const found = (r[2] || r[0]).toLowerCase(); 
      if (!out.resourcegroups.includes(found)) out.resourcegroups.push(found);
    });
    if ((m = [...text.matchAll(RE.device)])) m.forEach(r => {
      const v = r[1].toLowerCase(); 
      if (!out.deviceNames.includes(v)) out.deviceNames.push(v);
    });
    Object.keys(out).forEach(k => out[k] = Array.from(new Set(out[k])));
    return out;
  }

  function makePageSummary() {
    const text = (document.body && document.body.innerText) ? document.body.innerText : "";
    const entities = extractEntitiesFromText(text);
    const incidentMatch = text.match(/\b(?:incident|alert)[\s#:]*([A-Za-z0-9\-_]{6,})\b/i);
    const incidentId = incidentMatch ? incidentMatch[1] : null;
    const title = document.title || "";
    return { url: location.href, title, incidentId, entities };
  }

  let sendTimer = null;
  function sendSummary() {
    const summary = makePageSummary();
    try { browser.runtime.sendMessage({ type: "pagemeta:update", summary }); } catch (e) {}
  }

  const observer = new MutationObserver(() => { if (sendTimer) clearTimeout(sendTimer); sendTimer = setTimeout(sendSummary, 800); });
  observer.observe(document.body, { childList: true, subtree: true });
  sendSummary();

  if (location.hostname.includes("your-soar-domain")) {
    function hookSubmit() {
      const submitBtn = document.querySelector("button[type=submit], input[type=submit]");
      if (!submitBtn) return;
      if (submitBtn.dataset._soarHooked) return;
      submitBtn.dataset._soarHooked = "1";

      submitBtn.addEventListener("click", async function (ev) {
        const ticketTextEl = document.querySelector("#ticket-body, textarea[name='ticket'], textarea");
        const ticketSample = ticketTextEl ? ticketTextEl.value.slice(0, 2000) : (document.body.innerText || "").slice(0, 2000);
        const incidentIdField = document.querySelector("input[name='incident_id'], [data-incident-id]");
        const incidentId = incidentIdField ? (incidentIdField.value || incidentIdField.dataset.incidentId) : (makePageSummary().incidentId);

        const resp = await browser.runtime.sendMessage({ type: "validate:ticket", incidentId, ticketSample });
        if (resp && resp.conflicts && resp.conflicts.length > 0) {
          const lines = resp.conflicts.map(c => `${c.entity} (foundTenant=${c.foundTenant}, sourceTab='${c.sourceTitle}')`);
          alert("Potential cross-tenant entities detected in your investigation tabs:\n\n" + lines.join("\n") + "\n\nPlease review before sending.");
        }
      }, { capture: true });
    }

    const hookInterval = setInterval(() => { hookSubmit(); }, 800);
    setTimeout(() => clearInterval(hookInterval), 30000);
  }
})();