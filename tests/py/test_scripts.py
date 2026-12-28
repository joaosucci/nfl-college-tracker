"""Contas e leitores dos scripts de dados, sem internet."""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../../scripts"))
import f1  # noqa: E402
import futebol  # noqa: E402
import report  # noqa: E402
import schedule  # noqa: E402
import tennis  # noqa: E402
import translate  # noqa: E402
import ufc  # noqa: E402
import update_odds as odds  # noqa: E402
import update_transfers as transfers  # noqa: E402


def match(i, a, b, day, **more):
    return {"i": str(i), "t": [a, b], "d": f"2026-{day}T20:00Z", **more}


# quatro times, turno único: três rodadas de dois jogos, com ids seguidos
LEAGUE = [match(1, "1", "2", "04-01"), match(2, "3", "4", "04-01"), match(3, "1", "3", "04-08"), match(4, "2", "4", "04-08"), match(5, "1", "4", "04-15"), match(6, "2", "3", "04-15")]


def ids(weeks):
    return [sorted(g["i"] for g in w["games"]) for w in weeks]


class Futebol(unittest.TestCase):
    def test_rodadas_pelos_ids(self):
        weeks = futebol.rounds(LEAGUE)
        self.assertEqual(ids(weeks), [["1", "2"], ["3", "4"], ["5", "6"]])
        self.assertEqual([w["n"] for w in weeks], ["Rodada 1", "Rodada 2", "Rodada 3"])

    def test_adiado_com_id_novo_fica_na_rodada_dele(self):
        # seis times: um adiado não pesa na data da rodada
        pairs = ["12 34 56", "13 25 46", "14 26 35", "15 24 36", "16 23 45"]
        games = [match(r * 3 + i + 1, *pair, f"04-{r * 7 + 1:02}") for r, part in enumerate(pairs) for i, pair in enumerate(part.split())]
        weeks = futebol.rounds([*games, match(99, "1", "2", "05-20")])
        self.assertEqual(ids(weeks), [["2", "3", "99"], ["4", "5", "6"], ["7", "8", "9"], ["10", "11", "12"], ["13", "14", "15"]])

    def test_ids_que_nao_fecham(self):
        self.assertIsNone(futebol.rounds(LEAGUE[:-1]))
        self.assertIsNone(futebol.rounds([]))

    def test_rodadas_pela_data_guardam_o_adiado(self):
        weeks = futebol.rounds_by_date(LEAGUE, [])
        self.assertEqual(ids(weeks), [["1", "2"], ["3", "4"], ["5", "6"]])
        moved = [{**g, "d": "2026-05-20T20:00Z"} if g["i"] == "1" else g for g in LEAGUE]
        self.assertEqual(ids(futebol.rounds_by_date(moved, weeks)), [["1", "2"], ["3", "4"], ["5", "6"]])

    def test_volta_guarda_o_placar_da_ida_na_ordem_dela(self):
        first = match(1, "10", "20", "08-01", s=["2", "1"], c=1, e=1)
        second = match(2, "20", "10", "08-08", e=2)
        week = next(w for w in futebol.cup_weeks([("semifinals", first), ("semifinals", second)]))
        self.assertEqual(week["games"][1]["f"], ["1", "2"])

    def test_fase_com_a_competicao_antes(self):
        self.assertEqual(futebol.phase("playoffs---semifinals"), futebol.phase("semifinals"))
        self.assertEqual(futebol.phase("algo-que-nao-existe"), ("x", "Outros jogos"))

    def test_nomes(self):
        self.assertEqual(futebol.group_name("COPA LIBERTADORES - GROUP A"), "Grupo A")
        self.assertEqual(futebol.club_name("CLUBE DE REGATAS"), "Clube de Regatas")
        self.assertEqual(futebol.club_name("CSA"), "CSA")
        self.assertEqual(futebol.club_abbr("Botafogo", "Botafogo"), "BOT")

    def test_tabela_com_celula_mesclada(self):
        raw = '== Stadiums ==\n{| class="x"\n|-\n! Team !! City\n|-\n| [[Clube A|A]] || rowspan="2" | [[Rio]]\n|-\n| B<ref>nota</ref>\n|}\n'
        self.assertEqual(futebol.table(raw, "Stadiums"), [["A", "Rio"], ["B", "Rio"]])


class Calendario(unittest.TestCase):
    def test_semana_pelo_dia_em_brasilia(self):
        # 02h de segunda em UTC ainda é domingo em Brasília
        self.assertEqual(schedule.week_by_date(2, {"d": "2026-11-02T02:00Z"}), ("2-2026-10-26", "26 out a 1 nov"))
        self.assertEqual(schedule.week_by_date(2, {"d": "2026-11-02T04:00Z"}), ("2-2026-11-02", "2 a 8 nov"))
        self.assertEqual(schedule.week_by_date(3, {"d": "2026-06-05T00:00Z", "n": "NBA Finals - Game 1"})[1], "Finais da NBA")

    def event(self, name, state, kind=2, **more):
        def side(where, tid, score):
            return {"homeAway": where, "score": score, "team": {"id": tid, "abbreviation": f"T{tid}", "displayName": f"Time {tid}"}}
        return {"id": "7", "date": "2026-11-02T20:00Z", "season": {"type": kind}, "competitions": [{"competitors": [side("home", "1", "20"), side("away", "2", "17")], "status": {"type": {"name": name, "state": state, "completed": state == "post"}}, **more}]}

    def test_jogo_na_ordem_visitante_mandante(self):
        teams = {}
        g = schedule.brief(self.event("STATUS_FINAL", "post"), teams)
        self.assertEqual((g["t"], g["s"], g["c"]), (["2", "1"], ["17", "20"], 1))
        self.assertEqual(sorted(teams), ["1", "2"])

    def test_adiado_no_futebol_volta_a_ser_jogo_por_vir(self):
        g = schedule.brief(self.event("STATUS_POSTPONED", "post", kind=12345), {})
        self.assertEqual((g["st"], g["x"], "s" in g), ("pre", "Adiado", False))


class Formula1(unittest.TestCase):
    def test_nome_do_gp(self):
        self.assertEqual(f1.gp_of({"name": "Qatar Airways Australian Grand Prix", "date": "2026-03-08T04:00Z"}), ("GP da Austrália", "aus"))

    def test_sprint_sai_dos_pontos_da_corrida(self):
        table = dict(enumerate(f1.TABLE, 1))
        sprint = [{"a": str(p), "p": p, "pt": 9 - p} for p in range(1, 9)]
        race = [{"a": str(p), "p": p, "pt": table[p] + max(0, 9 - p)} for p in range(1, 12) if p in table]
        e = {"sessions": [{"k": "sprint", "rows": sprint}, {"k": "race", "rows": race}]}
        f1.split_sprint(e)
        self.assertEqual([r["pt"] for r in e["sessions"][1]["rows"]], list(f1.TABLE))

    def test_corrida_normal_nao_muda(self):
        rows = [{"a": str(p), "p": p, "pt": pt} for p, pt in enumerate(f1.TABLE, 1)] + [{"a": "11", "p": 11, "pt": 0}]
        e = {"sessions": [{"k": "race", "rows": rows}]}
        f1.split_sprint(e)
        self.assertEqual([r.get("pt") for r in rows], [*f1.TABLE, None])

    def test_quem_nao_largou(self):
        rows = [{"a": "1", "p": 1, "l": 50, "g": 1}, {"a": "2", "p": 2, "v": 1, "g": 2}, {"a": "3", "p": 3, "v": 20, "g": 3}, {"a": "4", "p": 4, "o": "dnf"}]
        e = {"sessions": [{"k": "race", "rows": rows}]}
        f1.starters(e, 2026)
        self.assertEqual([r.get("o") for r in e["sessions"][0]["rows"]], [None, None, "dnf", "dns"])
        self.assertEqual(rows[2]["l"], 30)


class Tenis(unittest.TestCase):
    def test_placar_do_outro_lado(self):
        self.assertEqual(tennis.flip("7-6(7-2) 3-6 1-0(10-8)"), "6-7(2-7) 6-3 0-1(8-10)")

    def test_placar_e_tiebreak(self):
        a = {"linescores": [{"value": 7, "tiebreak": 7}, {"value": 3}]}
        b = {"linescores": [{"value": 6, "tiebreak": 2}, {"value": 6}]}
        self.assertEqual(tennis.sets(a, b), "7-6(7-2) 3-6")

    def test_dia_em_brasilia(self):
        self.assertEqual(tennis.br_day("2026-01-20T01:00Z"), "2026-01-19")
        self.assertEqual(tennis.br_day("2026-01-20"), "2026-01-20")

    def row(self, i, rnd, a, b, state=2, win=0):
        return [i, "1", rnd, "2026-01-20", "", a, b, "6-4 6-4", state, win, "", 0, 0]

    def test_vencedor_que_seguiu_na_chave(self):
        ms = tennis.repair({"id": "1-2026"}, [self.row("a", 5, "10", "20", 0, -1), self.row("b", 6, "20", "30")])
        self.assertEqual(ms[0][8:10], [2, 1])

    def test_semifinal_marcada_como_final(self):
        ms = tennis.repair({"id": "1-2026"}, [self.row("a", 7, "10", "20") for _ in range(1)] + [[*self.row("b", 7, "10", "30")[:3], "2026-01-22", *self.row("b", 7, "10", "30")[4:]]])
        self.assertEqual([m[2] for m in ms], [6, 7])

    def test_campeao_que_jogou_como_segundo(self):
        people = {"10": ["Ana Silva", "bra"], "20": ["Eva Costa", "por"]}
        self.assertEqual(tennis.champion([*self.row("a", 7, "10", "20")[:7], "4-6 6-7(3-7)", 2, 1, "", 0, 0], people), ["20", "Eva Costa", "por", "Ana Silva", "6-4 7-6(7-3)"])


class Ufc(unittest.TestCase):
    def test_cartel(self):
        self.assertEqual([ufc.record(x) for x in ("37-12-0", "20-3-1", None)], ["37-12", "20-3-1", ""])

    def test_numeros_da_luta(self):
        self.assertEqual(ufc.value({"displayValue": "7/10"}), [7, 10])
        self.assertEqual(ufc.value({"displayValue": "1:05", "value": 65}), 65)

    def test_eventos_que_nao_sao_do_ufc(self):
        self.assertFalse(ufc.is_ufc({"name": "Dana White's Contender Series 80", "competitions": [{}]}))
        self.assertTrue(ufc.is_ufc({"name": "UFC 324", "competitions": [{}]}))

    def test_luta_principal_quando_sobra_uma_cancelada(self):
        def fight(*names):
            return {"competitors": [{"athlete": {"displayName": n}} for n in names]}
        main = fight("Ana Silva", "Eva Costa")
        self.assertIs(ufc.main_fight({"id": "0", "name": "UFC Fight Night: Silva vs. Costa", "competitions": [fight("A B", "C D"), main, fight("E F", "G H")]}), main)


class Odds(unittest.TestCase):
    def test_nomes_de_clube(self):
        self.assertGreaterEqual(odds.alike("CR Flamengo RJ", "Flamengo"), .75)
        self.assertLess(odds.alike("Flamengo", "Fluminense"), .75)

    def test_acha_o_jogo_com_mando_trocado(self):
        teams = {"1": ["FLA", "Flamengo"], "2": ["PAL", "Palmeiras"], "3": ["SAN", "Santos"]}
        at = odds.stamp("2026-05-01T20:00Z")
        games = [{"i": "a", "t": ["3", "2"], "at": at}, {"i": "b", "t": ["1", "2"], "at": at}, {"i": "c", "t": ["1", "2"], "at": at + 30 * 86400}]
        ev = {"commence_time": "2026-05-01T20:00Z", "home_team": "Palmeiras", "away_team": "Flamengo"}
        self.assertEqual(odds.find(ev, games, teams), (games[1], False))
        self.assertEqual(odds.find({**ev, "home_team": "Flamengo", "away_team": "Palmeiras"}, games, teams), (games[1], True))
        self.assertIsNone(odds.find({**ev, "home_team": "Grêmio", "away_team": "Vasco"}, games, teams)[0])

    def test_mando_trocado_nas_outras_apostas(self):
        self.assertEqual(odds.flip({"h": [-3.5, -110, 100], "d": [1, 2, 3], "t": [45.5, -105, -115]}), {"h": [3.5, 100, -110], "d": [3, 2, 1], "t": [45.5, -105, -115]})


class Transferencias(unittest.TestCase):
    def test_datas(self):
        for text in ("1 July 2026", "1 Jul 2026", "July 1, 2026", "2026-07-01", "{{dts|2026|7|1}}"):
            self.assertEqual(transfers.day_of(text), "2026-07-01", text)
        self.assertIsNone(transfers.day_of("verão"))

    def test_valores(self):
        for text, want in (("~$4,000,000", "US$ 4 mi"), ("€7.5m", "€ 7,5 mi"), ("£500,000 (€600,000)", "€ 600 mil"), ("R$ 12 million", "R$ 12 mi"), ("Undisclosed", "")):
            self.assertEqual(transfers.money(text), want, text)

    def test_tipos(self):
        for text, loan, want in (("Loan return", False, "volta"), ("Loan", False, "emprestimo"), ("End of contract", False, "fim"), ("Free transfer", False, "livre"), ("€5m", False, "compra"), ("€1m", True, "emprestimo")):
            self.assertEqual(transfers.kind(text, loan), want, text)

    def test_tabela_com_linha_e_coluna_mescladas(self):
        body = '\n{|\n! Date !! Player\n|-\n| rowspan=2 | 1 July || [[A|B]]\n|-\n| C\n|-\n| colspan="2" | D\n|}'
        self.assertEqual(transfers.table_rows(body), [(True, ["Date", "Player"]), (False, ["1 July", "[[A|B]]"]), (False, ["1 July", "C"]), (False, ["D", "D"])])


class Noticias(unittest.TestCase):
    def test_traducao_fiel(self):
        ok = translate.faithful
        self.assertTrue(ok("Bills win 27-20", "Bills vencem por 27 a 20"))
        self.assertTrue(ok("Allen throws four touchdowns", "Allen lança 4 touchdowns"))
        self.assertFalse(ok("Bills win 27-20", "Bills vencem por 27 a 21"))
        self.assertFalse(ok("Bills win", ""))
        self.assertFalse(ok("", "Inventado"))

    def test_resposta_estragada(self):
        self.assertEqual(translate.parse("não sei"), {})
        self.assertEqual(list(translate.parse('Aqui: {"itens": [{"i": 1, "t": "x"}]}')), [1])


class Report(unittest.TestCase):
    def test_aproveitamento_antes_do_jogo(self):
        self.assertAlmostEqual(report._pct("10-5", True, True), 9 / 14)
        self.assertAlmostEqual(report._pct("10-5", False, True), 10 / 14)
        self.assertIsNone(report._pct("", True, True))


if __name__ == "__main__":
    unittest.main()
