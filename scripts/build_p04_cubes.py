"""Build pre-aggregated multi-dimensional JSON cubes from cleaned P04.csv (19,988,450 rows).

Reads C:\\Ai-udon l\\data_cleaned\\P04.csv and C:\\Ai-udon l\\reports\\p04_cleaning_audit.json,
verifies 0-drift reconciliation across every generated cube, and outputs a compact JSON
bundle at C:\\Ai-udon l\\public\\data\\p04_cubes.json for sub-50ms browser filtering.
"""

from __future__ import annotations

import argparse
import csv
import datetime
import json
import math
import os
import sys
import time
from collections import Counter, defaultdict

csv.field_size_limit(min(sys.maxsize, 2**31 - 1))

BASE_DIR = r"C:\Ai-udon l"
DEFAULT_INPUT = os.path.join(BASE_DIR, "data_cleaned", "P04.csv")
DEFAULT_AUDIT = os.path.join(BASE_DIR, "reports", "p04_cleaning_audit.json")
DEFAULT_OUT = os.path.join(BASE_DIR, "public", "data", "p04_cubes.json")

IO_BUFFER_BYTES = 4 * 1024 * 1024

# 14 processing_days bins aligned with domain boundaries and Z-score cutoff (17.08 -> >= 18)
HIST_BIN_LABELS = [
    "< 0 วัน",
    "0 วัน",
    "1 วัน",
    "2 วัน",
    "3 วัน",
    "4 วัน",
    "5 วัน",
    "6–7 วัน",
    "8–10 วัน",
    "11–17 วัน",
    "18–30 วัน",
    "31–90 วัน",
    "91–365 วัน",
    "> 365 วัน",
]

CORR_VARS = [
    "received_year",
    "processing_days",
    "timely_yes",
    "has_sub_product",
    "has_sub_issue",
    "has_public_response",
    "has_tags",
]

CORR_LABELS_TH = [
    "ปีที่รับเรื่อง",
    "เวลาส่งต่อ (วัน)",
    "ตอบทันเวลา (Yes=1)",
    "มี Sub-product",
    "มี Sub-issue",
    "มีคำชี้แจงสาธารณะ",
    "มี Tags เฉพาะกลุ่ม",
]


def pdays_to_bin(p: int) -> int:
    """Map integer processing_days to one of 14 exact histogram bins."""
    if p < 0:
        return 0
    if p <= 5:
        return p + 1  # 0->1, 1->2, ..., 5->6
    if p <= 7:
        return 7
    if p <= 10:
        return 8
    if p <= 17:
        return 9
    if p <= 30:
        return 10
    if p <= 90:
        return 11
    if p <= 365:
        return 12
    return 13


def parse_iso_cached(raw: str, cache: dict[str, tuple[int, int, str]]) -> tuple[int, int, str]:
    """Parse strict YYYY-MM-DD strings with cache -> (ordinal, year, YYYY-MM)."""
    hit = cache.get(raw)
    if hit is not None:
        return hit
    dt = datetime.date.fromisoformat(raw)
    res = (dt.toordinal(), dt.year, raw[:7])
    cache[raw] = res
    return res


def new_core_acc() -> list:
    """Accumulator for Core Cube A cell:
    [n, sum_pd, sum_pd2, min_pd, max_pd, neg, gt30, z_out, nonzero, b0..b13] (23 ints)
    """
    return [0, 0, 0, 10**9, -(10**9), 0, 0, 0, 0] + [0] * 14


def new_small_acc() -> list:
    """Accumulator for Geo/Company cubes: [n, sum_pd, neg, gt30]."""
    return [0, 0, 0, 0]


def build_cubes(in_path: str, audit_path: str, out_path: str, top_companies_n: int = 60) -> dict:
    t0 = time.perf_counter()
    with open(audit_path, "r", encoding="utf-8") as fp:
        audit = json.load(fp)

    g_stats = audit["outliers"]["processing_days_stats"]
    g_mean = g_stats["sum"] / g_stats["count"]
    # Recover exact std from global variance check or use threshold from audit
    z_cutoff = 3.0 * g_stats["std"]

    # Map dictionaries dynamically, then reorder cleanly after Pass 1
    prod_index: dict[str, int] = {}
    via_index: dict[str, int] = {}
    state_index: dict[str, int] = {}
    timely_index = {"Yes": 0, "No": 1}

    def get_id(mapping: dict[str, int], val: str) -> int:
        idx = mapping.get(val)
        if idx is None:
            idx = len(mapping)
            mapping[val] = idx
        return idx

    core_cells: dict[tuple[int, int, int, int], list] = {}
    monthly_cells: dict[str, list] = {}
    state_cells: dict[tuple[int, int, int, int], list] = {}
    comp_overall: dict[str, list] = {}
    comp_raw_cells: dict[tuple[int, int, str, int], list] = {}
    comp_top_prod: dict[str, Counter] = defaultdict(Counter)

    issue_by_prod: dict[int, Counter] = defaultdict(Counter)
    resp_by_prod: dict[int, Counter] = defaultdict(Counter)
    year_freq: Counter[int] = Counter()

    # 7-variable streaming correlation accumulators
    k_vars = len(CORR_VARS)
    c_sum = [0.0] * k_vars
    c_sum2 = [0.0] * k_vars
    c_xy = [[0.0] * k_vars for _ in range(k_vars)]

    date_cache: dict[str, tuple[int, int, str]] = {}
    rows_read = 0

    with open(in_path, "r", encoding="utf-8", newline="", buffering=IO_BUFFER_BYTES) as fp:
        reader = csv.reader(fp)
        headers = next(reader)
        assert len(headers) == 15, f"Unexpected columns: {headers}"

        for row in reader:
            rows_read += 1
            ord_recv, yr, ym = parse_iso_cached(row[0], date_cache)
            ord_sent, _, _ = parse_iso_cached(row[11], date_cache)
            pdays = ord_sent - ord_recv
            b_idx = pdays_to_bin(pdays)

            prod = row[1] or "(ไม่ระบุ)"
            via = row[10] or "(ไม่ระบุ)"
            st = row[7] or "(ไม่ระบุ)"
            comp = row[6] or "(ไม่ระบุ)"
            tm = row[13]
            t_id = timely_index[tm]
            p_id = get_id(prod_index, prod)
            v_id = get_id(via_index, via)
            s_id = get_id(state_index, st)

            is_neg = 1 if pdays < 0 else 0
            is_gt30 = 1 if pdays > 30 else 0
            is_nz = 1 if pdays != 0 else 0
            is_z = 1 if abs(pdays - g_mean) > z_cutoff else 0
            is_yes = 1 if t_id == 0 else 0

            year_freq[yr] += 1

            # 1. Core Cube A
            ckey = (yr, p_id, v_id, t_id)
            cacc = core_cells.get(ckey)
            if cacc is None:
                cacc = new_core_acc()
                core_cells[ckey] = cacc
            cacc[0] += 1
            cacc[1] += pdays
            cacc[2] += pdays * pdays
            if pdays < cacc[3]:
                cacc[3] = pdays
            if pdays > cacc[4]:
                cacc[4] = pdays
            cacc[5] += is_neg
            cacc[6] += is_gt30
            cacc[7] += is_z
            cacc[8] += is_nz
            cacc[9 + b_idx] += 1

            # 2. Monthly Cube B: [n, timely_yes, sum_pd, neg, gt30]
            macc = monthly_cells.get(ym)
            if macc is None:
                macc = [0, 0, 0, 0, 0]
                monthly_cells[ym] = macc
            macc[0] += 1
            macc[1] += is_yes
            macc[2] += pdays
            macc[3] += is_neg
            macc[4] += is_gt30

            # 3. State Cube C: [n, sum_pd, neg, gt30]
            skey = (yr, p_id, s_id, t_id)
            sacc = state_cells.get(skey)
            if sacc is None:
                sacc = new_small_acc()
                state_cells[skey] = sacc
            sacc[0] += 1
            sacc[1] += pdays
            sacc[2] += is_neg
            sacc[3] += is_gt30

            # 4. Company accumulators
            co = comp_overall.get(comp)
            if co is None:
                co = [0, 0, 0, 0, 0]
                comp_overall[comp] = co
            co[0] += 1
            co[1] += is_yes
            co[2] += pdays
            co[3] += is_neg
            co[4] += is_gt30
            comp_top_prod[comp][prod] += 1

            rkey = (yr, p_id, comp, t_id)
            rc = comp_raw_cells.get(rkey)
            if rc is None:
                rc = new_small_acc()
                comp_raw_cells[rkey] = rc
            rc[0] += 1
            rc[1] += pdays
            rc[2] += is_neg
            rc[3] += is_gt30

            # 5. Issues & Company response by product
            issue_by_prod[p_id][row[3] or "(ไม่ระบุ)"] += 1
            resp_by_prod[p_id][row[12] or "(ไม่ระบุ)"] += 1

            # 6. Correlation streaming stats
            vec = (
                float(yr),
                float(pdays),
                float(is_yes),
                1.0 if row[2] else 0.0,
                1.0 if row[4] else 0.0,
                1.0 if row[5] else 0.0,
                1.0 if row[9] else 0.0,
            )
            for i in range(k_vars):
                vi = vec[i]
                if vi != 0.0:
                    c_sum[i] += vi
                    c_sum2[i] += vi * vi
                    for j in range(i, k_vars):
                        vj = vec[j]
                        if vj != 0.0:
                            c_xy[i][j] += vi * vj

    # Assertions against Pass 1/Pass 2 audit
    expected_rows = audit["rows_in"]
    assert rows_read == expected_rows, f"Row mismatch: {rows_read} != {expected_rows}"

    sum_n_core = sum(v[0] for v in core_cells.values())
    sum_pd_core = sum(v[1] for v in core_cells.values())
    sum_neg_core = sum(v[5] for v in core_cells.values())
    sum_gt30_core = sum(v[6] for v in core_cells.values())
    sum_z_core = sum(v[7] for v in core_cells.values())
    sum_nz_core = sum(v[8] for v in core_cells.values())
    sum_yes_core = sum(v[0] for k, v in core_cells.items() if k[3] == 0)

    recon = audit["reconciliation"]
    assert sum_n_core == recon["rows"]
    assert sum_pd_core == recon["sum_processing_days"]
    assert sum_yes_core == recon["timely_yes_count"]
    assert sum_neg_core == audit["outliers"]["negative_processing_days_count"]
    assert sum_gt30_core == audit["outliers"]["processing_days_gt_30_count"]
    assert sum_z_core == g_stats["z_outliers"], f"z_out mismatch: {sum_z_core} vs {g_stats['z_outliers']}"
    assert sum_nz_core == g_stats["iqr_outliers"], f"iqr_out mismatch: {sum_nz_core} vs {g_stats['iqr_outliers']}"
    assert sum(v[0] for v in monthly_cells.values()) == expected_rows
    assert sum(v[0] for v in state_cells.values()) == expected_rows
    assert sum(v[0] for v in comp_raw_cells.values()) == expected_rows

    # Order dimensions deterministically by frequency (descending)
    years_list = sorted(year_freq.keys())
    year_to_idx = {y: i for i, y in enumerate(years_list)}

    prod_counts = Counter()
    for (yr, p_id, v_id, t_id), acc in core_cells.items():
        prod_counts[p_id] += acc[0]
    inv_prod = {v: k for k, v in prod_index.items()}
    ordered_prods = [inv_prod[pid] for pid, _ in prod_counts.most_common()]
    old_to_new_prod = {prod_index[name]: i for i, name in enumerate(ordered_prods)}

    via_counts = Counter()
    for (yr, p_id, v_id, t_id), acc in core_cells.items():
        via_counts[v_id] += acc[0]
    inv_via = {v: k for k, v in via_index.items()}
    ordered_vias = [inv_via[vid] for vid, _ in via_counts.most_common()]
    old_to_new_via = {via_index[name]: i for i, name in enumerate(ordered_vias)}

    state_counts = Counter()
    for (yr, p_id, s_id, t_id), acc in state_cells.items():
        state_counts[s_id] += acc[0]
    inv_state = {v: k for k, v in state_index.items()}
    ordered_states = [inv_state[sid] for sid, _ in state_counts.most_common()]
    old_to_new_state = {state_index[name]: i for i, name in enumerate(ordered_states)}

    # Order Top N companies + "บริษัทอื่นๆ"
    sorted_comps = sorted(comp_overall.items(), key=lambda kv: kv[1][0], reverse=True)
    top_comp_names = [name for name, _ in sorted_comps[:top_companies_n]]
    other_cnt = len(sorted_comps) - len(top_comp_names)
    other_label = f"บริษัทอื่นๆ ({other_cnt:,} แห่ง)"
    comp_to_idx = {name: i for i, name in enumerate(top_comp_names)}
    other_idx = len(top_comp_names)
    ordered_companies = top_comp_names + [other_label]

    # Build final compact arrays
    core_cube = []
    for (yr, p_id, v_id, t_id), acc in sorted(core_cells.items()):
        core_cube.append(
            [year_to_idx[yr], old_to_new_prod[p_id], old_to_new_via[v_id], t_id] + acc
        )

    monthly_series = []
    for ym in sorted(monthly_cells.keys()):
        n, yes, sum_pd, neg, gt30 = monthly_cells[ym]
        is_partial = 1 if ym == "2026-12" else 0
        monthly_series.append([ym, n, yes, sum_pd, neg, gt30, is_partial])

    state_cube = []
    for (yr, p_id, s_id, t_id), acc in sorted(state_cells.items()):
        state_cube.append(
            [year_to_idx[yr], old_to_new_prod[p_id], old_to_new_state[s_id], t_id] + acc
        )

    comp_agg: dict[tuple[int, int, int, int], list] = {}
    for (yr, p_id, cname, t_id), acc in comp_raw_cells.items():
        c_idx = comp_to_idx.get(cname, other_idx)
        key = (year_to_idx[yr], old_to_new_prod[p_id], c_idx, t_id)
        cur = comp_agg.get(key)
        if cur is None:
            comp_agg[key] = list(acc)
        else:
            cur[0] += acc[0]
            cur[1] += acc[1]
            cur[2] += acc[2]
            cur[3] += acc[3]

    company_cube = [list(k) + v for k, v in sorted(comp_agg.items())]
    assert sum(r[4] for r in company_cube) == expected_rows

    # Top 80 Companies Scatter coordinates: [company, n, timely_pct, mean_pdays, top_product]
    company_scatter = []
    for name, (n, yes, sum_pd, neg, gt30) in sorted_comps[:80]:
        top_p = comp_top_prod[name].most_common(1)[0][0]
        company_scatter.append([
            name,
            n,
            round(yes / n * 100.0, 2),
            round(sum_pd / n, 4),
            top_p,
        ])

    # Compute exact Pearson Correlation Matrix (7x7)
    corr_matrix = [[0.0] * k_vars for _ in range(k_vars)]
    n_f = float(rows_read)
    for i in range(k_vars):
        corr_matrix[i][i] = 1.0
        var_i = c_sum2[i] - (c_sum[i] * c_sum[i]) / n_f
        for j in range(i + 1, k_vars):
            var_j = c_sum2[j] - (c_sum[j] * c_sum[j]) / n_f
            denom = math.sqrt(max(0.0, var_i * var_j))
            if denom == 0.0:
                r = 0.0
            else:
                cov = c_xy[i][j] - (c_sum[i] * c_sum[j]) / n_f
                r = round(max(-1.0, min(1.0, cov / denom)), 4)
            corr_matrix[i][j] = r
            corr_matrix[j][i] = r

    # Top Issues and Company Responses per Product (new index)
    top_issues_by_prod: dict[str, list] = {}
    top_resp_by_prod: dict[str, list] = {}
    for old_pid, cntr in issue_by_prod.items():
        new_pid = str(old_to_new_prod[old_pid])
        top_issues_by_prod[new_pid] = [[k, v] for k, v in cntr.most_common(10)]
    for old_pid, cntr in resp_by_prod.items():
        new_pid = str(old_to_new_prod[old_pid])
        top_resp_by_prod[new_pid] = [[k, v] for k, v in cntr.most_common(10)]

    # Exact Received Year stats & distribution
    year_dist = [[int(y), year_freq[y]] for y in years_list]

    payload = {
        "metadata": {
            "code": "P04",
            "title": "CFPB Consumer Complaint Database",
            "source_url": "https://www.consumerfinance.gov/data-research/consumer-complaints/",
            "scope": "สหรัฐฯ | 2011-12-01 ถึง 2026-12-19 (Partial Month: 2026-12 นับถึง 19 ธ.ค. 2026)",
            "version": "v1.0-cleaned (Lossless 19.99M)",
            "rows_total": rows_read,
            "cols_total": 15,
            "input_bytes": audit["input_bytes"],
            "output_bytes": audit["output_bytes"],
            "completeness_pct": audit["completeness_pct"],
            "complete_rows": audit["complete_rows"],
            "complete_rows_pct": audit["complete_rows_pct"],
            "pk_unique_pct": audit["primary_key"]["unique_rate_pct"],
            "exact_row_duplicates": audit["exact_row_duplicates"],
            "company_unique_count": len(comp_overall),
            "state_unique_count": len(ordered_states),
            "product_unique_count": len(ordered_prods),
            "sample_csv_url": "data/P04_sample.csv",
            "sample_rows": audit["sample_rows"],
            "generated_sec": round(time.perf_counter() - t0, 2),
        },
        "dictionaries": {
            "years": years_list,
            "products": ordered_prods,
            "submitted_via": ordered_vias,
            "timely": ["Yes", "No"],
            "states": ordered_states,
            "companies": ordered_companies,
            "hist_bins": HIST_BIN_LABELS,
        },
        "core_cube": core_cube,
        "monthly_series": monthly_series,
        "state_cube": state_cube,
        "company_cube": company_cube,
        "company_scatter": company_scatter,
        "year_dist": year_dist,
        "correlation": {
            "vars": CORR_VARS,
            "labels_th": CORR_LABELS_TH,
            "matrix": corr_matrix,
        },
        "top_issues_by_prod": top_issues_by_prod,
        "top_resp_by_prod": top_resp_by_prod,
        "cleaning_audit": {
            "encoding_in": audit["encoding_in"],
            "in_has_bom": audit["in_has_bom"],
            "encoding_out": audit["encoding_out"],
            "line_ending_out": audit["line_ending_out"],
            "malformed_rows_in": audit["malformed_rows_in"],
            "malformed_rows_out": audit["verification"]["malformed_rows_out"],
            "cells_trimmed_total": audit["cells_trimmed_total"],
            "untrimmed_cells_remaining": audit["verification"]["untrimmed_cells_remaining"],
            "na_tokens_normalized_total": audit["na_tokens_normalized_total"],
            "na_tokens_remaining": audit["verification"]["na_tokens_remaining"],
            "reconciliation": audit["reconciliation"],
            "verification": audit["verification"],
            "domain_checks": audit["domain_checks"],
            "outliers": audit["outliers"],
            "unique_missing_patterns": audit["unique_missing_patterns"],
            "top_missing_patterns": audit["top_missing_patterns"],
            "column_profiles": audit["column_profiles"],
            "pass1_sec": audit["pass1_sec"],
            "pass2_sec": audit["verification"]["pass2_sec"],
        },
    }

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "w", encoding="utf-8", newline="\n") as fp:
        json.dump(payload, fp, ensure_ascii=False, separators=(",", ":"))

    out_bytes = os.path.getsize(out_path)
    print(
        f"[CUBES BUILT] rows={rows_read:,} | core={len(core_cube):,} | monthly={len(monthly_series)} | "
        f"state={len(state_cube):,} | company={len(company_cube):,} | size={out_bytes:,} bytes | "
        f"time={payload['metadata']['generated_sec']}s",
        flush=True,
    )
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Build exact P04 pre-aggregated cubes.")
    parser.add_argument("--input", default=DEFAULT_INPUT)
    parser.add_argument("--audit", default=DEFAULT_AUDIT)
    parser.add_argument("--output", default=DEFAULT_OUT)
    args = parser.parse_args()
    build_cubes(args.input, args.audit, args.output)


if __name__ == "__main__":
    main()
