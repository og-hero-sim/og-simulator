//! The pixel comparison at the heart of the screenshot import (speed-up plan, part B), compiled to WebAssembly.
//!
//! It is a line-for-line port of `compare` in `src/engine/screenshot/match.ts`: the same arithmetic in the same
//! order on 64-bit floats, so it gives bit-identical scores (checked by `tests/engine/screenshot-wasm.test.ts`).
//! Everything else (finding the bag, building templates, trying positions, picking items) stays in TypeScript.
//! No game rules live here: it only compares pictures.
//!
//! The page talks to it through raw memory: `alloc` / `dealloc` for buffers, `compare` writes two f64s.

use std::alloc::{alloc as std_alloc, dealloc as std_dealloc, Layout};

const MISMATCH: f64 = 0.2;
const EVIDENCE_BASE: f64 = 0.6;
const FADE_MIN: f64 = 0.3;
const SHOW_THROUGH: [f64; 2] = [0.0, 0.3];
const GREY_SPREAD: f64 = 24.0;
const GREY_MAX: f64 = 1.3;
const GREY_COST: f64 = 0.12;
const FADE_COST: f64 = 0.15;
const SPARKLE_LUM: f64 = 170.0;
const SPARKLE_OVER: f64 = 90.0;
const RIM_WEIGHT: f64 = 0.35;

/// JavaScript's Math.max / Math.min for the values that occur here (never NaN).
#[inline(always)]
fn max(a: f64, b: f64) -> f64 {
    if a > b { a } else if b > a { b } else if a == 0.0 && b == 0.0 && (a.is_sign_positive() || b.is_sign_positive()) { 0.0 } else { a }
}
#[inline(always)]
fn min(a: f64, b: f64) -> f64 {
    if a < b { a } else if b < a { b } else if a == 0.0 && b == 0.0 && (a.is_sign_negative() || b.is_sign_negative()) { -0.0 } else { a }
}

/// A board (the bag resampled), its masks and empty-cell colour.
pub struct Board<'a> {
    pub width: usize,
    pub height: usize,
    /// RGBA bytes.
    pub data: &'a [u8],
    /// 1 = an empty-cell colour (or near-black) at this pixel.
    pub bg_mask: &'a [u8],
    /// 1 = could be empty cell (looser), for the rim.
    pub loose_mask: &'a [u8],
    /// The mean of the two cell colours.
    pub cell_bg: [f64; 3],
}

/// A template: opaque pixels as (x, y, r, g, b) and its rim as (x, y).
pub struct Template<'a> {
    pub px: &'a [f32],
    pub n: f64,
    pub rim: &'a [i16],
}

/// Mean similarity (0–1) and evidence of a template at board px (ox, oy): see `compare` in match.ts.
///
/// `need`: the caller only cares whether the score beats this. Once even a perfect rest can't reach it, the
/// comparison stops and returns -inf for both (pass -inf to always finish). Every pixel adds at most 1 to the sum,
/// and sparkles can shrink the count by at most 30%, so the bound below is never too low.
pub fn compare_core(board: &Board, t: &Template, ox: f64, oy: f64, fade: bool, need: f64) -> (f64, f64) {
    let w = board.width as f64;
    let h = board.height as f64;
    let data = board.data;
    let cell_bg = board.cell_bg;
    let mut sum = 0.0f64;
    let mut skipped = 0.0f64;
    let mut k = 0;
    let total = (t.px.len() / 5) as f64;
    let check = need > f64::NEG_INFINITY && t.n > 0.0;
    while k + 4 < t.px.len() {
        if check && k % 160 == 0 && k > 0 {
            let left = total - (k / 5) as f64;
            let n_min = t.n - min(skipped + left, t.n * 0.3);
            if n_min > 0.0 && (sum + left) / n_min < need - 1e-9 {
                return (f64::NEG_INFINITY, f64::NEG_INFINITY);
            }
        }
        let x = ox + t.px[k] as f64;
        let y = oy + t.px[k + 1] as f64;
        if x < 0.0 || y < 0.0 || x >= w || y >= h {
            k += 5;
            continue;
        }
        let p = (y * w + x) as usize;
        let i = p * 4;
        let tr = t.px[k + 2] as f64;
        let tg = t.px[k + 3] as f64;
        let tb = t.px[k + 4] as f64;
        let br = data[i] as f64;
        let bg = data[i + 1] as f64;
        let bb = data[i + 2] as f64;
        k += 5;
        let b_lum = 0.299 * br + 0.587 * bg + 0.114 * bb;
        if b_lum > SPARKLE_LUM && b_lum > 0.299 * tr + 0.587 * tg + 0.114 * tb + SPARKLE_OVER {
            skipped += 1.0;
            continue;
        }
        let tt = tr * tr + tg * tg + tb * tb;
        let mut sim = 1.0 - ((br - tr).abs() + (bg - tg).abs() + (bb - tb).abs()) / 765.0 / MISMATCH;
        let on_bg = board.bg_mask[p] != 0;
        if fade && tt > 0.0 && !on_bg {
            for kk in SHOW_THROUGH {
                let rr = br - kk * cell_bg[0];
                let rg = bg - kk * cell_bg[1];
                let rb = bb - kk * cell_bg[2];
                let a = min(1.0, max(FADE_MIN, (rr * tr + rg * tg + rb * tb) / tt));
                let d = ((rr - a * tr).abs() + (rg - a * tg).abs() + (rb - a * tb).abs()) / (765.0 * max(0.5, a));
                sim = max(sim, 1.0 - d / MISMATCH - (1.0 - a) * FADE_COST);
            }
        }
        if fade && !on_bg && max(max(br, bg), bb) - min(min(br, bg), bb) <= GREY_SPREAD {
            let lum = 0.299 * tr + 0.587 * tg + 0.114 * tb;
            if lum > 0.0 {
                let g = min(GREY_MAX, max(FADE_MIN, (br + bg + bb) / 3.0 / lum));
                let dg = ((br - g * lum).abs() + (bg - g * lum).abs() + (bb - g * lum).abs()) / (765.0 * max(0.5, g));
                sim = max(sim, 1.0 - dg / MISMATCH - GREY_COST);
            }
        }
        sum += max(0.0, sim);
    }
    let n = t.n - min(skipped, t.n * 0.3);
    if fade && !t.rim.is_empty() {
        let mut bad = 0.0f64;
        let mut all = 0.0f64;
        let mut k = 0;
        while k + 1 < t.rim.len() {
            let x = ox + t.rim[k] as f64;
            let y = oy + t.rim[k + 1] as f64;
            k += 2;
            if x < 0.0 || y < 0.0 || x >= w || y >= h {
                continue;
            }
            all += 1.0;
            if board.loose_mask[(y * w + x) as usize] == 0 {
                bad += 1.0;
            }
        }
        if all != 0.0 {
            sum *= 1.0 - RIM_WEIGHT * (bad / all);
        }
    }
    (if n > 0.0 { sum / n } else { 0.0 }, sum - n * EVIDENCE_BASE)
}

// ---------------------------------------------------------------- the WebAssembly interface

/// A buffer of `len` bytes (8-byte aligned), for the page to fill.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    unsafe { std_alloc(Layout::from_size_align(len.max(1), 8).unwrap()) }
}

/// Frees a buffer from `alloc` (the same `len`).
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    std_dealloc(ptr, Layout::from_size_align(len.max(1), 8).unwrap());
}

/// `compare_core` on buffers from `alloc`. Writes score then evidence (two f64s) at `out`.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn compare(
    data: *const u8,
    bg_mask: *const u8,
    loose_mask: *const u8,
    width: usize,
    height: usize,
    cell_r: f64,
    cell_g: f64,
    cell_b: f64,
    px: *const f32,
    px_len: usize,
    n: f64,
    rim: *const i16,
    rim_len: usize,
    ox: f64,
    oy: f64,
    fade: u32,
    need: f64,
    out: *mut f64,
) {
    let pixels = width * height;
    let board = Board {
        width,
        height,
        data: std::slice::from_raw_parts(data, pixels * 4),
        bg_mask: std::slice::from_raw_parts(bg_mask, pixels),
        loose_mask: std::slice::from_raw_parts(loose_mask, pixels),
        cell_bg: [cell_r, cell_g, cell_b],
    };
    let t = Template {
        px: std::slice::from_raw_parts(px, px_len),
        n,
        rim: if rim_len == 0 { &[] } else { std::slice::from_raw_parts(rim, rim_len) },
    };
    let (score, evidence) = compare_core(&board, &t, ox, oy, fade != 0, need);
    *out = score;
    *out.add(1) = evidence;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn board(px: &[[u8; 3]], w: usize) -> (Vec<u8>, Vec<u8>) {
        let data = px.iter().flat_map(|c| [c[0], c[1], c[2], 255]).collect();
        (data, vec![0; px.len() / 1.max(w) * w])
    }

    #[test]
    fn a_perfect_match_scores_one() {
        let (data, mask) = board(&[[200, 10, 10], [10, 200, 10]], 2);
        let b = Board { width: 2, height: 1, data: &data, bg_mask: &mask, loose_mask: &mask, cell_bg: [0.0; 3] };
        let px = [0.0, 0.0, 200.0, 10.0, 10.0, 1.0, 0.0, 10.0, 200.0, 10.0];
        let t = Template { px: &px, n: 2.0, rim: &[] };
        let (score, evidence) = compare_core(&b, &t, 0.0, 0.0, false, f64::NEG_INFINITY);
        assert_eq!(score, 1.0);
        assert!((evidence - 0.8).abs() < 1e-12);
    }

    #[test]
    fn pixels_off_the_board_are_left_out_and_far_colours_score_zero() {
        let (data, mask) = board(&[[0, 0, 0]], 1);
        let b = Board { width: 1, height: 1, data: &data, bg_mask: &mask, loose_mask: &mask, cell_bg: [0.0; 3] };
        let px = [0.0, 0.0, 255.0, 255.0, 255.0, 5.0, 5.0, 1.0, 1.0, 1.0];
        let t = Template { px: &px, n: 2.0, rim: &[] };
        assert_eq!(compare_core(&b, &t, 0.0, 0.0, false, f64::NEG_INFINITY).0, 0.0);
    }

    #[test]
    fn max_and_min_follow_javascript() {
        assert_eq!(max(0.0, -0.0).to_bits(), 0.0f64.to_bits());
        assert_eq!(min(0.0, -0.0).to_bits(), (-0.0f64).to_bits());
        assert_eq!(max(1.5, 2.0), 2.0);
        assert_eq!(min(1.5, 2.0), 1.5);
    }
}
