import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { bootSimulator, pickIphone, startSafari } from "../scripts/ios_safari_check.mjs";
const device = pickIphone(JSON.parse(execFileSync("xcrun", ["simctl","list","devices","available","-j"])));
console.log(device);
await bootSimulator(device);
const { driver, stop } = await startSafari(device);
const js = (s, a) => driver.execute(s, a);
let dy = 0;
const touch = async (steps) => { await driver.actions({ actions: [{ type: "pointer", id: "f", parameters: { pointerType: "touch" }, actions: [...steps, { type: "pause", duration: 50 }] }] }); await driver.release(); };
const at = (x, y, duration = 0) => ({ type: "pointerMove", x: Math.round(x), y: Math.round(y - dy), duration, origin: "viewport" });
const tap = (x, y) => touch([at(x, y), { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }]);
const swipe = (x, y, to) => touch([at(x, y), { type: "pointerDown", button: 0 }, at((x + to) / 2, y, 120), at(to, y, 120), { type: "pointerUp", button: 0 }]);
const PROBE = "http://localhost:4400/page.html";
const APP = "http://localhost:4321/study/en/";
const step = async (name, f) => { try { console.log("##", name, JSON.stringify(await f())); } catch (e) { console.log("##", name, "FAILED", e.message); } };
await step("calibrate", async () => { await driver.navigate(PROBE); await sleep(1500); await tap(200, 300); await sleep(800); const xy = await js("return window.xy"); if (xy) dy = xy[1] - 300; return { xy, dy }; });
await step("no gesture", async () => { await driver.navigate(PROBE); await sleep(800); await js("say('script')"); await sleep(900); return js("return {log,tries}"); });
const probe = (on, gesture, extra = "") => step(`${gesture.name} speak on ${on}${extra}`, async () => {
  await driver.navigate(`${PROBE}?on=${on}${extra}`); await sleep(700); await gesture(); await sleep(1300); return js("return {log,tries}"); });
const aTap = () => tap(200, 300), aSwipe = () => swipe(120, 300, 300);
let base = APP;
const openApp = async () => {
  await driver.navigate(base);
  for (let i = 0; i < 60 && !(await js("return !!document.querySelector('.reveal-button') && !document.querySelector('.view-tabs')?.hasAttribute('inert')")); i++) await sleep(300);
  await sleep(1200);
  await js(`window.said=[];const o=speechSynthesis.speak.bind(speechSynthesis);speechSynthesis.speak=(u)=>{const n={text:u.text,active:navigator.userActivation?.isActive};u.addEventListener('start',()=>n.started=true);u.addEventListener('error',e=>n.error=e.error);o(u);n.speaking=speechSynthesis.speaking||speechSynthesis.pending;said.push(n)};
   window.ev=[];for(const t of['pointerdown','pointerup','pointercancel','touchend','click'])document.addEventListener(t,e=>ev.push(t+':'+(e.target.className||e.target.tagName)),true)`);
};
const box = (sel) => js("const e=document.querySelector(arguments[0]);if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]", [sel]);
const state = () => js("return {muteButton:document.querySelector('.sound-toggle')?.getAttribute('aria-pressed'),revealed:!!document.querySelector('.study-card.is-revealed'),said,ev}");
const cardSwipe = async () => { const y = Math.min((await box(".study-card"))[1], 420); await swipe(110, y, 330); await sleep(900); };
const tapOn = async (sel) => { const b = await box(sel); if (!b) throw new Error(`no ${sel}: ${JSON.stringify(await state())}`); await tap(b[0], b[1]); await sleep(900); };
const shot = (name) => execFileSync("xcrun", ["simctl", "io", device.udid, "screenshot", `shots/${name}.png`]);
// Every revealed card, whether it is a concept card (never read aloud), and what reached the voice.
const card = () => js("return {hanzi:document.querySelector('.answer-hanzi,.prompt-hanzi')?.textContent,concept:!document.querySelector('.speak-button'),muteButton:document.querySelector('.sound-toggle').getAttribute('aria-pressed'),said:said.splice(0)}");
execFileSync("mkdir", ["-p", "shots"]);
for (const [name, url] of [["before", APP.replace("4321", "4322")], ["after", APP]]) {
  base = url;
  await step(`${name}: tap Show answer, Got it, Show answer...`, async () => { await openApp(); const seen = []; for (let i = 0; i < 3; i++) { await tapOn(".reveal-button"); seen.push(await card()); await tapOn(".decision-buttons .button-primary"); } return seen; });
  await step(`${name}: only swipes`, async () => { await openApp(); shot(`${name}-opened`); const seen = []; for (let i = 0; i < 3; i++) { await cardSwipe(); seen.push(await card()); await cardSwipe(); } shot(`${name}-swiped`); return seen; });
  await step(`${name}: tap the sound button, then only swipes`, async () => { await openApp(); await tapOn(".sound-toggle"); shot(`${name}-tapped`); const seen = [await card()]; for (let i = 0; i < 4; i++) { await cardSwipe(); seen.push(await card()); await cardSwipe(); } return seen; });
}
await driver.quit(); await stop();
