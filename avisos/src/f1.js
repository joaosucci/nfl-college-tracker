// Fórmula 1: um evento da ESPN é a etapa inteira. Vira uma sessão por vez (treino, quali, sprint, corrida), com os pilotos e as equipes no lugar dos times.
// Treino não tem aviso: vai sem ninguém, só para o fim dele pedir a atualização do site.
const SOON = 30 * 60e3;
const OFF = { STATUS_POSTPONED: "adiada", STATUS_CANCELED: "cancelada" };
const KINDS = { Race: ["race", "Corrida"], Qual: ["quali", "Quali"], SR: ["sprint", "Sprint"], SS: ["sq", "Quali da sprint"] };
// o placar não diz a equipe do piloto: quem segue uma delas recebe o mesmo que quem segue um piloto. Os ids são os de data/f1.json do site
const TEAMS = ["106893", "106842", "106921", "106892", "123988", "106922", "111427", "132212", "106967", "123986", "132211"].map((id) => ({ id, name: "" }));
const PLACES = {
  "Abu Dhabi": "de Abu Dhabi", Australian: "da Austrália", Austrian: "da Áustria", Azerbaijan: "do Azerbaijão", Bahrain: "do Bahrein", Belgian: "da Bélgica", British: "da Grã-Bretanha", Canadian: "do Canadá", Chinese: "da China",
  Dutch: "da Holanda", Hungarian: "da Hungria", Italian: "da Itália", Japanese: "do Japão", "Las Vegas": "de Las Vegas", "Mexico City": "da Cidade do México", Miami: "de Miami", Monaco: "de Mônaco", Portuguese: "de Portugal", Qatar: "do Catar",
  "Saudi Arabian": "da Arábia Saudita", Singapore: "de Singapura", Spanish: "da Espanha", "Barcelona-Catalunya": "de Barcelona", "São Paulo": "de São Paulo", "Sao Paulo": "de São Paulo", Turkish: "da Turquia", "United States": "dos Estados Unidos",
};
// "Etihad Airways Abu Dhabi Grand Prix" -> "GP de Abu Dhabi"
const gp = (name) => { const k = Object.keys(PLACES).filter((x) => name.includes(x)).sort((a, b) => name.lastIndexOf(b) - name.lastIndexOf(a))[0]; return k ? `GP ${PLACES[k]}` : name.replace(/Grand Prix/, "GP"); };

export function readF1(e, now = Date.now()) {
  return e.competitions.map((c) => {
    const [key, label] = KINDS[c.type?.abbreviation] || ["", "Treino"], st = c.status.type, left = Date.parse(c.date) - now;
    const order = [...(c.competitors || [])].sort((a, b) => a.order - b.order);
    return {
      id: String(c.id), page: `${e.id}${key ? `/${key}` : ""}`, date: c.date, state: st.state, off: OFF[st.name] ? `${label} ${OFF[st.name]}` : "", soon: st.state === "pre" && left > 0 && left <= SOON,
      key, label, name: gp(e.name), teams: key ? [...order.map((x) => ({ id: String(x.id), name: "" })).sort((a, b) => a.id - b.id), ...TEAMS] : [],
      top: st.state === "post" ? order.slice(0, 3).map((x) => x.athlete?.displayName || "").filter(Boolean) : [], // antes do fim muda a toda hora
    };
  });
}

const podium = (g) => g.top.map((n, i) => `${i + 1}º ${n}`).join(", ");
const title = (g) => ({ race: `${g.top[0]} vence o ${g.name}`, sprint: `${g.top[0]} vence a sprint`, quali: `Pole de ${g.top[0]}`, sq: `${g.top[0]} larga em 1º na sprint` })[g.key];
export function diffF1(prev, g, now = Date.now()) {
  const out = [], add = (type, key, t, body) => out.push({ type, key, title: t, body, minor: false });
  if (!g.key) return out;
  const label = `${g.label} · ${g.name}`;
  if (g.off) {
    if (!prev.off) add("final", "off", g.off, g.name);
    return out;
  }
  if (g.soon && prev.soon === false && prev.state === "pre") add("soon", "soon", `${g.label} em ${Math.max(1, Math.round((Date.parse(g.date) - now) / 60e3))} min`, g.name);
  if (prev.state === "pre" && g.state === "in") add("start", "start", { race: "Começou a corrida", sprint: "Começou a sprint" }[g.key] || `Começou: ${g.label.toLowerCase()}`, g.name);
  if (prev.state !== "post" && g.state === "post") add("final", "final", g.top.length ? title(g) : `Fim: ${label}`, [g.key === "race" ? "" : g.name, podium(g)].filter(Boolean).join(" · "));
  return out;
}

export const f1Line = (g) => `${g.label}, ${g.name}: ${g.off ? g.off.toLowerCase() : g.state === "in" ? "em andamento" : podium(g)}`;

// notícias da ESPN do Brasil: a lista traz outros esportes junto. Quem é citado no título é avisado, mesmo sem a marca da ESPN
const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function f1News(items, site) {
  const [drivers, teams] = site.conferences.map((c) => c.teams.map((t) => [String(t.id), t.name]));
  const words = [...drivers.map(([id, n]) => [id, plain(n).split(" ").at(-1)]), ...teams.map(([id, n]) => [id, plain(n)])];
  return items.map((i) => {
    const text = ` ${plain(i.body).replace(/[^a-z0-9]+/g, " ")} `;
    return { ...i, teams: [...new Set([...i.teams, ...words.filter(([, w]) => text.includes(` ${w} `)).map(([id]) => id)])] };
  });
}
