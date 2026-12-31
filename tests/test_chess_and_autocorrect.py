import unittest

from autocorrect import autocorrect_moves, canonicalize_san_shape, tokenize_movetext
from chess_engine import Board


class ChessEngineTests(unittest.TestCase):
    def test_starting_position_legal_moves(self):
        board = Board()
        self.assertEqual(len(board.legal_moves()), 20)

    def test_castling_and_en_passant_and_promotion(self):
        # En passant
        b = Board("rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2")
        sans = set(b.legal_san_map().keys())
        self.assertIn("exd6", sans)

        # Promotion with check
        b2 = Board("4k3/3P4/8/8/8/8/8/4K3 w - - 0 1")
        sans2 = set(b2.legal_san_map().keys())
        self.assertIn("d8=Q+", sans2)
        self.assertIn("d8=R+", sans2)
        self.assertIn("d8=N", sans2)

        # Castling blocked when passing through check
        b3 = Board("4k3/8/8/8/8/5r2/8/R3K2R w KQ - 0 1")
        sans3 = set(b3.legal_san_map().keys())
        self.assertNotIn("O-O", sans3)
        self.assertIn("O-O-O", sans3)

    def test_disambiguation_and_checkmate(self):
        # Fool's mate
        res = autocorrect_moves("1. f3 e5 2. g4 Qh4#")
        self.assertEqual([m["san"] for m in res["moves"]], ["f3", "e5", "g4", "Qh4#"])
        self.assertTrue(res["summary"]["all_valid"])

        # Knight disambiguation Nbd2
        b = Board("4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1")
        sans = set(b.legal_san_map().keys())
        self.assertIn("Nbd2", sans)
        self.assertIn("Nfd2", sans)


class AutocorrectTests(unittest.TestCase):
    def test_lowercase_b_pawn_vs_bishop(self):
        self.assertEqual(canonicalize_san_shape("b4"), "b4")
        self.assertEqual(canonicalize_san_shape("bc4"), "Bc4")
        self.assertEqual(canonicalize_san_shape("bxf7+"), "Bxf7+")
        self.assertEqual(canonicalize_san_shape("nf3"), "Nf3")
        self.assertEqual(canonicalize_san_shape("0-0"), "O-O")

    def test_direct_ocr_typos(self):
        raw = "1. e4 c5 2. Wf3 Nc6 3. Bb5 g6 4. 0-0 Bg7 5. c3 nf6 6. d4 ed4 7. cxd4 e6"
        res = autocorrect_moves(raw)
        sans = [m["san"] for m in res["moves"]]
        self.assertEqual(
            sans,
            ["e4", "c5", "Nf3", "Nc6", "Bb5", "g6", "O-O", "Bg7", "c3", "Nf6", "d4", "cxd4", "cxd4", "e6"],
        )
        # Check statuses
        self.assertEqual(res["moves"][2]["status"], "corrected")  # Wf3 -> Nf3
        self.assertEqual(res["moves"][6]["status"], "normalized")  # 0-0 -> O-O
        self.assertEqual(res["moves"][9]["status"], "normalized")  # nf6 -> Nf6
        self.assertEqual(res["moves"][11]["status"], "corrected")  # ed4 -> cxd4

    def test_beam_search_lookahead_fixes_earlier_legal_but_wrong_move(self):
        # Suppose the kid wrote 4. e3 (actually 4. c3), and then 5. d4 exd4 6. cxd4!
        # At move 4, e3 is completely legal (exact!), whereas c3 is visually close (cost 0.35).
        # Because 6. cxd4 is only legal if the c-pawn moved to c3 (not e3 -> cxd4 is illegal or wrong pawn),
        # wait: on move 6 after 4. e3 Nf6 5. d4 exd4, White STILL has c2 pawn so cxd4 isn't legal from c3,
        # wait: from c2, cxd4 is NOT legal! Only c2-c3 then c3xd4 makes cxd4 legal!
        raw = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. e3 Nf6 5. d4 exd4 6. cxd4"
        res = autocorrect_moves(raw)
        sans = [m["san"] for m in res["moves"]]
        self.assertEqual(
            sans,
            ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d4", "exd4", "cxd4"],
        )
        # Move 4 White (index 6) must have been repaired from e3 -> c3!
        self.assertEqual(res["moves"][6]["raw"], "e3")
        self.assertEqual(res["moves"][6]["san"], "c3")
        self.assertEqual(res["moves"][6]["status"], "corrected")

    def test_tokenize_strips_headers_and_comments(self):
        pgn = '[White "Leo"]\n[Black "Sam"]\n1. e4 {good} e5 2. Nf3 Nc6 1-0'
        tokens, result = tokenize_movetext(pgn)
        self.assertEqual(tokens, ["e4", "e5", "Nf3", "Nc6"])
        self.assertEqual(result, "1-0")


if __name__ == "__main__":
    unittest.main()
