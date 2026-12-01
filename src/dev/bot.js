// 개발용 자동 입력 (헤드리스 테스트에서 캐릭터 움직임 확인)
export class Bot {
  constructor(seed = 1) {
    this.t = 0; this.seed = seed;
    this.inp = { mx: 0, my: 0, held: 0, counters: [0, 0, 0, 0, 0] };
    this.nextAct = 1 + (seed % 3);
    this.dir = 0;
  }
  think(sim, ent) {
    this.t += 1 / 60;
    const a = this.t * 0.6 + this.seed * 1.7;
    this.inp.mx = Math.cos(a) * 0.9;
    this.inp.my = Math.sin(a * 1.3) * 0.9;
    this.nextAct -= 1 / 60;
    if (this.nextAct <= 0) {
      this.nextAct = 0.8 + ((this.seed * 13 + Math.floor(this.t)) % 7) * 0.3;
      const k = Math.floor(this.t * 3 + this.seed) % 5;
      this.inp.counters[k] = (this.inp.counters[k] + 1) & 255;
    }
    return this.inp;
  }
}
