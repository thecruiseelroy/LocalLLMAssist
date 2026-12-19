import assert from "node:assert/strict";
import { createServer } from "../src/server.js";
import { normalizeFactKey, classifyFactTtlMs, saveFactCache, lookupFactCache, clearFactCache } from "../src/services/factCacheService.js";
import { dispatchJarvisAction, parseDeterministicCommand } from "../src/services/geminiService.js";
import { classifyApprovalReply } from "../src/services/agentMailService.js";
import { getScheduleMode, checkUiDomConsistency, buildPlanMarkdown, isWorkOrSeoContaminated } from "../src/services/evolverService.js";
import { getEdmontonDateParts } from "../src/services/newsletterService.js";
import { runGameAgentNightlyStep } from "../src/services/gameAgentService.js";
import { hashPassword } from "../src/services/authService.js";
import { AGENT_PROFILES, isEditableFileAllowed, applyExactPatchToFile, extractEditableBlocks, extractFencedCode, parseShipperDirective, parseSeniorReviewResponse } from "../src/services/agentWarRoomService.js";

const server = createServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

try {
  // 1. Health check & Local Qwen config
  const healthRes = await fetch(`${base}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, "ONLINE");
  assert.equal(health.aiProvider, "ollama");
  assert.ok(health.aiModel.includes("qwen"));

  // 2. State snapshot check
  const stateRes = await fetch(`${base}/api/state`);
  assert.equal(stateRes.status, 200);
  const st = await stateRes.json();
  assert.equal(st.devices.length, 3);
  assert.ok(st.lights.length >= 6);
  assert.equal(st.climateRoutines.length, 5);
  assert.equal(st.settings.aiProvider, "ollama");

  // 3. Static 800x480 Kiosk UI + Talking Head Face check
  const uiRes = await fetch(`${base}/`);
  assert.equal(uiRes.status, 200);
  const html = await uiRes.text();
  assert.ok(html.includes("Atlas"));
  assert.ok(html.includes("bmo-face-svg"));
  assert.ok(html.includes("kbdModal"));

  // 4. J.A.R.V.I.S. command check
  const jarvisRes = await fetch(`${base}/api/jarvis/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "System status check" }),
  });
  assert.equal(jarvisRes.status, 200);
  const jarvis = await jarvisRes.json();
  assert.equal(jarvis.success, true);
  assert.ok(jarvis.speech && jarvis.speech.length > 0);
  console.log("JARVIS_TEST_OK:", { action: jarvis.action, model: jarvis.model, speech: jarvis.speech });

  // 5. Switch TV device endpoint check
  const switchRes = await fetch(`${base}/api/tv/active`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "samsung_tu690t" }),
  });
  assert.equal(switchRes.status, 200);
  const switched = await switchRes.json();
  assert.equal(switched.activeDevice.id, "samsung_tu690t");

  // Restore default Living Room device
  await fetch(`${base}/api/tv/active`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "ember_living_room" }),
  });

  // 6. Grounded Fact Cache normalization, TTL classification, save, hit & API instant replay
  assert.equal(classifyFactTtlMs("What is NVDA stock price right now?"), 10 * 60 * 1000);
  assert.equal(classifyFactTtlMs("Latest Edmonton news today"), 90 * 60 * 1000);
  assert.equal(classifyFactTtlMs("Who is the president of the United States?"), 7 * 24 * 60 * 60 * 1000);
  assert.equal(
    normalizeFactKey("Who is the president of the United States?"),
    normalizeFactKey("Who's currently the US president?")
  );
  saveFactCache("Who is the president of the United States?", "Donald Trump is currently the President of the United States.", "president of united states");
  const hit = lookupFactCache("Who's currently the US president?");
  assert.ok(hit && hit.speech.includes("Donald Trump"));

  const cachedRes = await fetch(`${base}/api/jarvis/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "Who's currently the US president?" }),
  });
  assert.equal(cachedRes.status, 200);
  const cachedJson = await cachedRes.json();
  assert.equal(cachedJson.action, "cached_fact");
  assert.equal(cachedJson.model, "fact-cache (instant)");
  clearFactCache();

  // 7. Multi-action task dispatch check
  const multi = await dispatchJarvisAction({
    actions: [
      { action: "control_lights", target: "bedroom", brightness: 25, speech: "Lights dimmed." },
      { action: "control_thermostat", temperature: 20, speech: "Thermostat set." },
    ],
    speech: "Bedroom dimmed and thermostat set.",
  });
  assert.equal(multi.success, true);
  assert.deepEqual(multi.actions, ["control_lights", "control_thermostat"]);

  const multiCmdRes = await fetch(`${base}/api/jarvis/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "Dim the bedroom lights to 25 percent and set thermostat to 20" }),
  });
  assert.equal(multiCmdRes.status, 200);
  const multiCmdJson = await multiCmdRes.json();
  assert.equal(multiCmdJson.action !== "launch_app", true);
  assert.deepEqual(multiCmdJson.actions, ["control_lights", "control_thermostat"]);
  assert.ok(multiCmdJson.model.includes("(instant)"));

  // 8. Non-launch mentions of app/device words must NOT hijack queries into launch_app or lights
  saveFactCache("Who is the prime minister of Canada?", "Mark Carney is the Prime Minister of Canada.", "prime minister of canada");
  const pmRes = await fetch(`${base}/api/jarvis/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "Who is the prime minister of Canada?" }),
  });
  assert.equal(pmRes.status, 200);
  const pmJson = await pmRes.json();
  assert.notEqual(pmJson.action, "launch_app");
  assert.equal(pmJson.action, "cached_fact");
  clearFactCache();

  // Explicit launch phrasing DOES parse as launch_app; mentions inside questions do NOT
  assert.equal(parseDeterministicCommand("Who is the prime minister of Canada?"), null);
  assert.equal(parseDeterministicCommand("Who owns YouTube?"), null);
  assert.equal(parseDeterministicCommand("How fast is the speed of light?"), null);
  assert.equal(parseDeterministicCommand("Tell me about Amazon Prime"), null);
  assert.equal(parseDeterministicCommand("Open YouTube")?.action, "launch_app");
  assert.equal(parseDeterministicCommand("Launch Prime Video")?.appName, "PRIME");

  // 9. AgentMail email command classifier & Evolver status/pause endpoints
  assert.equal(classifyApprovalReply("APPROVE\n\nOn Thu wrote:\n> old email"), "approved");
  assert.equal(classifyApprovalReply("reject this one"), "rejected");
  assert.equal(classifyApprovalReply("What are you working on right now?"), "status");
  assert.equal(classifyApprovalReply("I am going home please pause it"), "pause");
  assert.equal(classifyApprovalReply("resume now"), "resume");
  assert.equal(classifyApprovalReply("make it focus on Edmonton weather"), "feedback");
  const evRes = await fetch(`${base}/api/evolver/status`);
  assert.equal(evRes.status, 200);
  const evJson = await evRes.json();
  assert.equal(evJson.state && typeof evJson.state.cycleCount === "number", true);
  assert.ok(["daytime", "nightly"].includes(evJson.mode));
  assert.equal(getScheduleMode(new Date("2026-12-17T19:00:00Z")), "daytime"); // 12:00 Edmonton
  assert.equal(getScheduleMode(new Date("2026-12-18T06:00:00Z")), "nightly"); // 23:00 Edmonton
  const domCheck = checkUiDomConsistency();
  assert.equal(domCheck.ok, true, `Missing UI IDs: ${domCheck.missing.join(", ")}`);

  // 10. Edmonton week clock, Game Agent build validation & static /games/ serving
  const parts = getEdmontonDateParts(new Date("2026-12-17T19:00:00Z"));
  assert.equal(parts.dateStr, "2026-12-17");
  assert.ok(/^2026-W\d{2}$/.test(parts.weekKey));
  const gameStep = await runGameAgentNightlyStep(true);
  assert.equal(gameStep.ok, true);
  assert.ok(gameStep.slug);
  const gameRes = await fetch(`${base}/games/${gameStep.slug}/`);
  assert.equal(gameRes.status, 200);
  const gameHtml = await gameRes.text();
  assert.ok(gameHtml.includes("gameCanvas"));

  // 11. Detailed human-readable handoff plan formatter
  const sampleMd = buildPlanMarkdown(
    {
      id: "plan-test",
      cycleNumber: 9,
      createdAt: "2026-12-17T20:00:00Z",
      status: "pending_approval",
      title: "Sample Handoff",
      rationale: "Detailed clarity for Sean.",
      steps: ["Inspect logs", "Verify tests"],
      skill: { triggers: ["sample test"], type: "web_briefing", query: "edmonton weather" },
    },
    { user: { name: "Sean Craig", location: "Edmonton, AB" } },
    ["Sample snippet"]
  );
  assert.ok(sampleMd.includes("## 1. Executive Summary"));
  assert.ok(sampleMd.includes("## 3. How It Works"));
  assert.ok(sampleMd.includes("## 8. Live Status & Handoff Log"));

  // 12. Pi-native Plans dashboard, JSON feed & Apps Script bridge
  const plansHtmlRes = await fetch(`${base}/plans`);
  assert.equal(plansHtmlRes.status, 200);
  const plansHtml = await plansHtmlRes.text();
  assert.ok(plansHtml.includes("Atlas AUTONOMOUS HANDOFF PLANS"));
  const plansApiRes = await fetch(`${base}/api/plans`);
  assert.equal(plansApiRes.status, 200);
  const plansJson = await plansApiRes.json();
  assert.equal(plansJson.ok, true);
  assert.equal(Array.isArray(plansJson.active), true);
  assert.equal(Array.isArray(plansJson.archive), true);
  const scriptRes = await fetch(`${base}/api/google/apps-script`);
  assert.equal(scriptRes.status, 200);
  const scriptTxt = await scriptRes.text();
  assert.ok(scriptTxt.includes("function doPost"));
  assert.equal(isWorkOrSeoContaminated({ title: "Neo Digital SEO Radar", rationale: "marketing briefings" }), true);
  assert.equal(isWorkOrSeoContaminated({ title: "Bouldering Coach & Movie Night", rationale: "climbing and lighting" }), false);

  // 13. Multi-Agent War Room UI, External Login Gate & Code Patch Safety Guardrails
  const agentsPage = await fetch(`${base}/agents`);
  assert.equal(agentsPage.status, 200);
  const agentsHtml = await agentsPage.text();
  assert.ok(agentsHtml.includes("Atlas LIVE AGENT CHAT ROOM"));

  const loginPage = await fetch(`${base}/login`);
  assert.equal(loginPage.status, 200);
  const loginHtml = await loginPage.text();
  assert.ok(loginHtml.includes("Atlas AGENT PORTAL"));

  // Open access by default (even over forwarded proxy headers) so dashboard opens directly
  const extDirectPage = await fetch(`${base}/agents`, {
    headers: { "x-forwarded-for": "203.0.113.5" },
    redirect: "manual",
  });
  assert.equal(extDirectPage.status, 200);

  // Simulated external tunnel traffic requires session auth when AGENT_REQUIRE_AUTH=true
  const prevReqAuth = process.env.AGENT_REQUIRE_AUTH;
  const prevUser = process.env.AGENT_PORTAL_USER;
  const prevHash = process.env.AGENT_PORTAL_PASS_HASH;
  process.env.AGENT_REQUIRE_AUTH = "true";
  process.env.AGENT_PORTAL_USER = "sean";
  process.env.AGENT_PORTAL_PASS_HASH = hashPassword("test-smoke-pass");
  try {
    const extDeniedApi = await fetch(`${base}/api/agents/state`, {
      headers: { "x-forwarded-for": "203.0.113.5" },
    });
    assert.equal(extDeniedApi.status, 401);

    const extDeniedPage = await fetch(`${base}/agents`, {
      headers: { "x-forwarded-for": "203.0.113.5" },
      redirect: "manual",
    });
    assert.equal(extDeniedPage.status, 302);

    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.5" },
      body: JSON.stringify({ username: "sean", password: "test-smoke-pass" }),
    });
    assert.equal(loginRes.status, 200);
    const cookieHeader = loginRes.headers.get("set-cookie") || "";
    assert.ok(cookieHeader.includes("vega_session="));
    const sessionPair = cookieHeader.split(";")[0];

    const extAllowed = await fetch(`${base}/api/agents/state`, {
      headers: { "x-forwarded-for": "203.0.113.5", Cookie: sessionPair },
    });
    assert.equal(extAllowed.status, 200);
    const extState = await extAllowed.json();
    assert.ok(Array.isArray(extState.agents));
    assert.ok(Array.isArray(extState.editableFiles));
  } finally {
    if (prevReqAuth === undefined) delete process.env.AGENT_REQUIRE_AUTH;
    else process.env.AGENT_REQUIRE_AUTH = prevReqAuth;
    if (prevUser === undefined) delete process.env.AGENT_PORTAL_USER;
    else process.env.AGENT_PORTAL_USER = prevUser;
    if (prevHash === undefined) delete process.env.AGENT_PORTAL_PASS_HASH;
    else process.env.AGENT_PORTAL_PASS_HASH = prevHash;
  }

  assert.equal(isEditableFileAllowed("src/services/geminiService.js"), true);
  assert.equal(isEditableFileAllowed("src/services/authService.js"), false);
  assert.equal(isEditableFileAllowed(".env"), false);
  assert.equal(applyExactPatchToFile("src/services/authService.js", "export function hashPassword", "tamper").ok, false);
  assert.equal(applyExactPatchToFile("src/services/geminiService.js", "tiny", "replacement").ok, false);
  const blocks = extractEditableBlocks("src/services/factCacheService.js");
  assert.ok(blocks.length >= 2);
  const fenced = extractFencedCode("Sure @Architect!\n```js\nfunction demo() { return 1; }\n```");
  assert.equal(fenced.prose, "Sure @Architect!");
  assert.equal(fenced.code, "function demo() { return 1; }");

  // 14. Dedicated Shipper agent profile, Senior Reviewer (Gemini API) & directive routing
  assert.equal(AGENT_PROFILES.shipper?.id, "shipper");
  assert.equal(AGENT_PROFILES.shipper?.badge, "SHIPPER");
  assert.equal(AGENT_PROFILES.senior?.id, "senior");
  assert.equal(AGENT_PROFILES.senior?.badge, "SENIOR");
  assert.equal(AGENT_PROFILES.reviewer?.role, "QA & Verification");
  assert.deepEqual(parseSeniorReviewResponse('{"approved":true,"feedback":"Looks clean."}'), { approved: true, feedback: "Looks clean." });
  assert.deepEqual(parseSeniorReviewResponse('```json\n{"approved":false,"feedback":"Missing return."}\n```'), { approved: false, feedback: "Missing return." });
  assert.equal(parseSeniorReviewResponse("not json").approved, false);
  assert.deepEqual(parseShipperDirective("@Shipper flatten and push to github"), { mode: "agent-batch" });
  assert.deepEqual(parseShipperDirective("@Shipper flatten entire repo and push"), { mode: "full" });
  assert.deepEqual(parseShipperDirective("push to github"), { mode: "push" });
  assert.equal(parseShipperDirective("make the neon glow brighter"), null);

  // 15. Equal Co-Op wage/bonus system & Team Building random events
  const bonusRes = await fetch(`${base}/api/agents/rewards/bonus`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: "all", amount: 500, reason: "Smoke test equal Co-Op bonus" }),
  });
  assert.equal(bonusRes.status, 200);
  const bonusBody = await bonusRes.json();
  assert.equal(bonusBody.ok, true);
  assert.equal(bonusBody.entry.agentId, "all");
  assert.equal(bonusBody.entry.perAgentAmount, 500);
  const tbRes = await fetch(`${base}/api/agents/team-building/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(tbRes.status, 200);
  const tbBody = await tbRes.json();
  assert.equal(tbBody.ok, true);
  assert.ok(tbBody.event?.title);
  const stateWithRewardsRes = await fetch(`${base}/api/agents/state`);
  assert.equal(stateWithRewardsRes.status, 200);
  const stateWithRewards = await stateWithRewardsRes.json();
  assert.equal(stateWithRewards.rewards.equalBaseSalary, 150000);
  assert.ok(stateWithRewards.rewards.totalBonusesPaid >= 500);
  assert.ok(stateWithRewards.teamBuilding.totalEvents >= 1);

  // 16. QA Review Room audit endpoint
  const qaRes = await fetch(`${base}/api/qa/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(qaRes.status, 200);
  const qaBody = await qaRes.json();
  assert.equal(qaBody.ok, true);
  assert.ok(qaBody.report?.git?.branch);

  // 17. Fortune 500 PM -> Manager -> Steve (CEO) Press Room endpoint
  const pressRes = await fetch(`${base}/api/press/brief`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ team: "dev", title: "Smoke Test Keynote", commitHash: "abc1234" }),
  });
  assert.equal(pressRes.status, 200);
  const pressBody = await pressRes.json();
  assert.equal(pressBody.ok, true);
  assert.ok(pressBody.brief?.body.includes("Press Release"));

  // 18. Live Moonshot Feature Plugin Registry endpoint
  const featsRes = await fetch(`${base}/api/features`);
  assert.equal(featsRes.status, 200);
  const featsBody = await featsRes.json();
  assert.equal(featsBody.ok, true);
  assert.ok(Array.isArray(featsBody.features));

  // 19. Autonomous 3-Agent Debug Room scan endpoint
  const dbgRes = await fetch(`${base}/api/debug/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(dbgRes.status, 200);
  const dbgBody = await dbgRes.json();
  assert.equal(dbgBody.ok, true);

  // 20. Internal 5-Inch Touchscreen UI Studio Room endpoint
  const uiStudioRes = await fetch(`${base}/api/ui-studio/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(uiStudioRes.status, 200);
  const uiStudioBody = await uiStudioRes.json();
  assert.equal(uiStudioBody.ok, true);

  console.log("ALL_SMOKE_TESTS_PASSED");
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  server.close();
  process.exit(process.exitCode || 0);
}
