import { Sim } from './sim.js';
import { GameView } from './gameview.js';
import { HostSource, ClientSource } from './view.js';
import { STAGES } from './stages/index.js';
import { encodeSnapshot, decodeSnapshot } from '../net/codec.js';
import { NET } from '../config.js';
import { computeAwards } from './awards.js';
import { ItemSystem } from './items.js';

const STEP = 1 / 60;

// 판 진행. role: 'host'(로컬 포함) | 'client'
export class Session {
  constructor(app, role, net) {
    this.app = app;
    this.role = role;
    this.net = net; // {broadcast(obj), sendBinary(buf), send(obj)} 또는 null
    this.view = new GameView(app.ctx);
    this.sim = null;
    this.logic = null;
    this.stage = null;
    this.phase = 'none';
    this.phaseT = 0;
    this.acc = 0;
    this.roster = [];
    this.hudT = 0;
    this.snapT = 0;
    this.remoteInputs = new Map();
    this.totalMoney = 0;
    this.history = [];
    this.onResults = null;
    this.onPhase = null;
    this.evBatch = [];
    this.botInputs = null;
  }

  // ─────────── 호스트 ───────────
  startStage(stageId, roster, seed = (Math.random() * 1e9) | 0) {
    this.roster = roster.map((r) => ({ ...r }));
    this.stageId = stageId;
    this.seed = seed;
    this.lastRes = null;
    const stage = STAGES[stageId];
    this.stage = stage;
    if (this.sim) { this.sim.dispose(); this.sim = null; }
    this.app.ctx.fx.clear();
    if (this.net) this.net.broadcast({ t: 'stage', id: stageId, seed, roster: this.roster.map(slim), total: this.totalMoney });
    const sim = new Sim({ playerCount: this.roster.length });
    this.sim = sim;
    sim.items = new ItemSystem(sim);
    sim.onEvent((ev) => {
      if (ev.t === 'useitem' && this.onItemUsed) this.onItemUsed(ev);
      this.view.handle(ev);
      if (this.net) this.evBatch.push(ev);
    });
    this.view.buildStage(stage, seed, sim);
    this.app.hud.setStage(stage, this.roster);
    this.logic = stage.createLogic(sim, { players: this.roster.length, seed, roster: this.roster, session: this });
    sim.stage = this.logic;
    const pts = this.logic.spawnPoints(this.roster.length);
    this.roster.forEach((r, i) => {
      const p = sim.spawnPlayer({ slot: r.slot, charId: r.charId, name: r.name, cos: r.cos || null }, pts[i]);
      r.ent = p;
      p.frozen = true;
      sim.items.setKit(p, r.kit);
    });
    this.view.setSource(new HostSource(sim));
    this.setPhase(stage.noIntro ? 'play' : 'intro');
    this.acc = 0;
    if (this.app.audio) this.app.audio.music(stage.music || 'trot');
  }

  setPhase(ph, extra = {}) {
    this.phase = ph;
    this.phaseT = 0;
    const ev = { t: 'phase', ph, ...extra };
    if (this.role === 'host') {
      if (this.net) this.evBatch.push(ev);
      if (ph === 'play') {
        for (const r of this.roster) if (r.ent) r.ent.frozen = false;
        this.logic.start && this.logic.start();
      }
      if (ph === 'intro' || ph === 'count') for (const r of this.roster) if (r.ent) r.ent.frozen = ph !== 'count' ? true : true;
    }
    this.app.hud.phase(ev, this.stage);
    if (this.onPhase) this.onPhase(ev);
  }

  hostUpdate(dt) {
    const sim = this.sim;
    if (!sim) return;
    this.phaseT += dt;
    // 단계 진행
    if (this.phase === 'intro' && this.phaseT > 3.2) this.setPhase('count');
    else if (this.phase === 'count' && this.phaseT > 3.0) this.setPhase('play');
    else if (this.phase === 'play' && this.logic.timeMax) {
      this.logic.time = Math.max(0, this.logic.time - dt);
      if (this.logic.time <= 0 || (this.logic.isDone && this.logic.isDone())) {
        this.logic.endSequence && this.logic.endSequence();
        this.setPhase('end');
      }
    } else if (this.phase === 'end') {
      const done = this.logic.endStep ? this.logic.endStep(dt) : true;
      if ((done && this.phaseT > 1.6) || this.phaseT > 12) this.finish();
    }
    // 고정 스텝
    this.acc += Math.min(dt, 0.35);
    while (this.acc >= STEP) {
      this.feedInputs();
      sim.step(STEP);
      this.acc -= STEP;
    }
    this.view.source.alpha = this.acc / STEP;
    // HUD
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 0.2;
      const h = { t: 'hud', ...this.logic.hud(), phase: this.phase };
      this.view.handle(h);
      this.app.hud.update(h);
      if (this.net) this.evBatch.push(h);
    }
    // 네트워크 전송
    if (this.net) {
      this.snapT -= dt;
      if (this.evBatch.length) { this.net.broadcast({ t: 'ev', l: this.evBatch }); this.evBatch = []; }
      if (this.snapT <= 0) {
        this.snapT = 1 / NET.snapshotHz;
        this.net.sendBinary(encodeSnapshot(sim));
      }
    }
  }

  feedInputs() {
    const input = this.app.input;
    for (const r of this.roster) {
      if (r.local && r.device) {
        const s = input.get(r.device);
        if (s) this.sim.setInput(r.slot, s);
      } else if (r.bot) {
        this.sim.setInput(r.slot, r.bot.think(this.sim, r.ent));
      } else {
        const inp = this.remoteInputs.get(r.slot);
        if (inp) this.sim.setInput(r.slot, inp);
      }
    }
  }

  finish() {
    const res = this.logic.results();
    gradeResult(res);
    // 엔빵: 1인당 몫 (10원 단위)
    res.payN = Math.max(1, this.roster.length);
    res.pay = Math.trunc(res.money / res.payN / 10) * 10;
    const players = this.roster.map((r) => ({ slot: r.slot, charId: r.charId, stats: r.ent ? r.ent.stats : {} }));
    res.awards = computeAwards(players, res);
    this.totalMoney += res.money;
    res.total = this.totalMoney;
    this.history.push({ stage: res.stage, money: res.money, pass: res.pass, pay: res.pay });
    res.history = this.history;
    this.setPhase('results');
    // 결과 화면 동안 춤
    for (const r of this.roster) {
      if (!r.ent || r.ent.shipped) continue;
      r.ent.emote = res.pass ? 1 + ((r.slot * 7 + 3) % 5) : 0;
      if (!res.pass) this.sim.knock(r.ent, { x: Math.random() - 0.5, z: 1 }, 1, 2, { force: true, time: 99, silent: true });
    }
    res.rid = Math.random().toString(36).slice(2, 10);
    this.lastRes = res;
    if (this.net) { this.net.broadcast({ t: 'ev', l: this.evBatch }); this.evBatch = []; this.net.broadcast({ t: 'results', r: res }); }
    if (this.onResults) this.onResults(res);
    if (this.app.audio) this.app.audio.music(res.pass ? 'win' : 'lose');
  }

  // 다시 들어온 손님한테 지금 판 상태 통째로 보내기
  resyncFor(pid) {
    const sim = this.sim;
    if (!this.net || !sim) return;
    this.net.send(pid, { t: 'stage', id: this.stageId, seed: this.seed, roster: this.roster.map(slim), total: this.totalMoney - (this.phase === 'results' && this.lastRes ? this.lastRes.money : 0) });
    const l = [];
    for (const e of sim.entities.values()) l.push(sim.spawnEvent(e));
    l.push({ t: 'phase', ph: this.phase === 'results' ? 'end' : this.phase });
    l.push({ t: 'hud', ...this.logic.hud(), phase: this.phase });
    this.net.send(pid, { t: 'ev', l });
    if (this.phase === 'results' && this.lastRes) this.net.send(pid, { t: 'results', r: this.lastRes });
  }

  // ─────────── 클라이언트 ───────────
  clientStage(msg) {
    const stage = STAGES[msg.id];
    this.stage = stage;
    this.roster = msg.roster;
    this.totalMoney = msg.total || 0;
    this.app.ctx.fx.clear();
    this.view.buildStage(stage, msg.seed, null);
    this.app.hud.setStage(stage, this.roster);
    this.src = new ClientSource();
    this.src.delay = NET.interpDelay;
    this.view.setSource(this.src);
    if (this.app.audio) this.app.audio.music(stage.music || 'trot');
  }

  clientMessage(msg) {
    if (msg.t === 'stage') this.clientStage(msg);
    else if (msg.t === 'ev') {
      for (const ev of msg.l) {
        if (ev.t === 'useitem' && this.onItemUsed) this.onItemUsed(ev);
        if (ev.t === 'phase') this.setPhase(ev.ph, ev);
        else if (ev.t === 'hud') { this.view.handle(ev); this.app.hud.update(ev); }
        else this.view.handle(ev);
      }
    } else if (msg.t === 'results') {
      this.totalMoney = msg.r.total;
      if (this.onResults) this.onResults(msg.r);
      if (this.app.audio) this.app.audio.music(msg.r.pass ? 'win' : 'lose');
    }
  }

  clientBinary(buf) {
    const snap = decodeSnapshot(buf);
    if (snap && this.src) this.src.push(snap);
  }

  // ─────────── 공통 ───────────
  update(dt) {
    if (this.role === 'host') this.hostUpdate(dt);
    else this.phaseT += dt;
    this.view.frame(dt);
    this.app.hud.tick(dt, this);
  }

  stop() {
    this.view.clear();
    if (this.sim) { this.sim.dispose(); this.sim = null; }
    this.logic = null;
    this.phase = 'none';
  }
}

function slim(r) { return { slot: r.slot, charId: r.charId, name: r.name }; }

// 등급: 목표 달성 여부 + 돈. 목표는 채웠어도 적자면 '깐다'
export function gradeResult(res) {
  const met = !!res.pass;
  let pos = 0, neg = 0;
  for (const l of res.lines || []) { if (l.amount > 0) pos += l.amount; else neg -= l.amount; }
  let grade;
  if (met && res.money <= 0) grade = 'debt';
  else if (met && res.great && res.money > 0 && neg <= pos * 0.25) grade = 'great';
  else if (met) grade = 'pass';
  else grade = 'fail';
  res.grade = grade;
  res.pass = grade === 'pass' || grade === 'great';
  res.great = grade === 'great';
  return res;
}
