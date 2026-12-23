// Pede ao GitHub para atualizar os dados do site quando um jogo acaba, porque o agendamento dele atrasa horas.
// Só funciona com o segredo GITHUB_KEY no Worker; sem ele, nada aqui roda.
const URL = "https://api.github.com/repos/joaosucci/nfl-college-tracker/actions/workflows/update.yml/dispatches";
const DELAY = 2 * 60e3; // a ESPN leva um pouco para fechar as estatísticas
const AGAIN = 30 * 60e3; // e ainda corrige depois: pede mais uma vez, meia hora após o último fim de jogo
const GAP = 10 * 60e3; // jogos que acabam juntos viram um pedido só
const RETRY = 5 * 60e3;
const TRIES = 6;
export const GAME_EVERY = 2 * 60e3; // com jogo que ninguém segue, basta olhar de vez em quando

export class Rotina {
  // "store" guarda o plano (get e put): o Worker pode ser desligado entre um alarme e outro
  constructor(env, store) {
    this.env = env;
    this.store = store;
    this.plan = store.get("rotina") || { at: 0, again: 0, last: 0, tries: 0 }; // 0 = nada marcado
    this.info = store.get("rotinaInfo") || {};
  }
  get on() { return !!this.env.GITHUB_KEY; }
  ms(x) { return this.env.ROTINA_MS || x; } // ROTINA_MS: só nos testes
  save(change) { this.store.put("rotina", this.plan = { ...this.plan, ...change }); }

  // um jogo acabou: só a liga dele é atualizada. "lgs" junta as que acabaram desde o último pedido
  ended(now, lg) {
    if (!this.on) return;
    this.save({ at: this.plan.at || Math.max(now + this.ms(DELAY), this.plan.last + this.ms(GAP)), again: now + this.ms(AGAIN), lgs: [...new Set([...(this.plan.lgs || []), lg])] });
  }

  // quando é o próximo pedido
  next() { return this.on ? Math.min(...[this.plan.at, this.plan.again].filter(Boolean), Infinity) : Infinity; }

  async run(now) {
    if (this.next() > now) return;
    const { at, again, tries, lgs = [] } = this.plan;
    const left = { at: at > now ? at : 0, again: again > now ? again : 0 };
    if (!left.at && !left.again) left.lgs = [];
    let error = "";
    try {
      const r = await fetch(URL, {
        method: "POST", signal: AbortSignal.timeout(10e3), body: JSON.stringify({ ref: "main", inputs: { force: "true", ligas: lgs.join(",") } }),
        headers: { Authorization: `Bearer ${this.env.GITHUB_KEY.trim()}`, Accept: "application/vnd.github+json", "User-Agent": "sport-stats-avisos" },
      });
      if (!r.ok) error = `HTTP ${r.status}`;
    } catch (e) { error = String(e.message || e); }
    const em = new Date(now).toISOString();
    if (!error) {
      this.save({ ...left, last: now, tries: 0 });
      this.info = { pedido: em };
    } else {
      // depois de algumas falhas desiste deste jogo; o agendamento do GitHub ainda recupera os dados
      const stop = tries + 1 >= TRIES;
      this.save(stop ? { ...left, tries: 0 } : { ...left, lgs, at: now + this.ms(RETRY), tries: tries + 1 });
      this.info = { ...this.info, erro: error, erroEm: em };
    }
    this.store.put("rotinaInfo", this.info);
  }

  status() { return { ligada: this.on, ...this.info, proximo: Number.isFinite(this.next()) ? new Date(this.next()).toISOString() : null }; }
}
