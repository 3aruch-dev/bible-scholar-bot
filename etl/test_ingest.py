import numpy as np

from ingest import pack_edges, parse_vpl, parse_xrefs


def test_parse_vpl_maps_codes_and_sections():
    v = parse_vpl("GEN 1:1 In the beginning\nSIR 1:1 All wisdom\nJOH 3:16 For God\nGEN 1:1 dup\n")
    assert [x["osis"] for x in v] == ["Gen.1.1", "Sir.1.1", "John.3.16"]
    assert [x["section"] for x in v] == ["OT", "AP", "NT"]
    assert [x["id"] for x in v] == [0, 1, 2]


def test_parse_xrefs_takes_range_start_and_drops_unknown():
    idx = {"Gen.1.1": 0, "Prov.8.22": 1, "John.1.1": 2}
    edges, dropped = parse_xrefs("hdr\nGen.1.1\tProv.8.22-Prov.8.30\t59\nGen.1.1\tJohn.1.1\t-3\nGen.1.1\tFoo.1.1\t5\n", idx)
    assert sorted(edges) == [(0, 1, 59), (0, 2, -3)]
    assert dropped == 1


def test_pack_edges_sorted_and_negative_weights_roundtrip():
    buf = pack_edges([(0, 2, -3), (0, 1, 59), (40000, 1, 7)])
    u = np.frombuffer(buf, dtype=np.uint16).reshape(-1, 3)
    w = np.frombuffer(buf, dtype=np.int16).reshape(-1, 3)[:, 2]
    assert w.tolist() == [59, 7, -3]
    assert u[1, 0] == 40000
