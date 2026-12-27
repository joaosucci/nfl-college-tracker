"""Aviso de fonte parada (scripts/saude.py), sem falar com o GitHub."""
import datetime as dt
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../../scripts"))
import saude  # noqa: E402

NOW = dt.datetime(2026, 12, 27, 12, tzinfo=dt.timezone.utc)
FRESH = int(NOW.timestamp()) - 3600


def load(old=None, **extra):
    def f(name):
        key = saude.FILES.get(name, ("", "seen"))[1]
        d = {"seen": {"x": FRESH}} if name == "odds.json" else {key: FRESH}
        if name == "contracts-nfl.json":
            d.update(season=2026, cap=301.2)
        return {**d, **((old or {}).get(name) or {})}
    return f


class Saude(unittest.TestCase):
    def test_em_dia(self):
        self.assertEqual(saude.stopped(NOW, load()), [])

    def test_parada_vazia_e_data_em_texto(self):
        bad = saude.stopped(NOW, load({"rates.json": {"updated": FRESH - 5 * 86400}, "rankings-ufc.json": {"updated": "2026-12-20T10:00:00+00:00"}, "portal-cfb.json": {"updated": None}}))
        self.assertEqual([t for _, t in bad], ["sem data de atualização", "parado desde 20/12/2026", "parado desde 22/12/2026"])

    def test_teto_salarial_que_falta(self):
        bad = saude.stopped(NOW, load({"contracts-nfl.json": {"season": 2027, "cap": None}}))
        self.assertEqual(bad[0][0], "Teto salarial da NFL de 2027")

    def test_so_avisa_na_terceira_falha_seguida(self):
        run = lambda *xs: [{"conclusion": x} for x in xs]
        self.assertTrue(saude.failing(run("failure", "cancelled", "failure", "failure", "success")))
        self.assertFalse(saude.failing(run("failure", "failure", "success")))

    def rodar(self, bad, open_, month=12):
        calls = []
        def api(path, method="GET", body=None):
            if method != "GET":
                calls.append((method, path, body))
                return {}
            return {"workflow_runs": []} if "runs" in path else open_
        class Now(dt.datetime):
            @classmethod
            def now(cls, tz=None):
                return NOW.replace(month=month)
        with mock.patch.object(saude, "api", api), mock.patch.object(saude, "stopped", lambda now: list(bad)), mock.patch.object(sys, "argv", ["x", "--avisar"]), \
                mock.patch.object(saude.dt, "datetime", Now), mock.patch("builtins.print"):
            saude.main()
        return calls

    def test_abre_nao_repete_e_fecha(self):
        bad, bot = [("Odds", "parado desde 01/12/2026")], {"login": "github-actions[bot]"}
        body = self.rodar(bad, [])[0][2]["body"]
        issue = {"title": saude.SOURCE, "number": 7, "user": bot, "body": body}
        self.assertEqual(self.rodar(bad, [issue]), [])
        self.assertEqual([c[1] for c in self.rodar([], [issue])], ["issues/7/comments", "issues/7"])
        self.assertEqual(len(self.rodar([*bad, ("Estádios", "x")], [issue])), 2)
        self.assertEqual(len(self.rodar(bad, [{**issue, "user": {"login": "outra-pessoa"}}])), 1)  # issue de outra pessoa não conta

    def test_lista_anual_uma_vez(self):
        self.assertIn("CAP", self.rodar([], [], month=3)[0][2]["body"])
        self.assertEqual(self.rodar([], [{"title": "Lista anual do site: 03/2026", "number": 1, "user": {"login": "github-actions[bot]"}, "body": ""}], month=3), [])


if __name__ == "__main__":
    unittest.main()
