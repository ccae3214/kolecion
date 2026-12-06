//! 整頁掃描檔的履歷照片：頁面只有一張接近整頁的圖片時，無法用「內嵌圖片」找照片，
//! 改在這張整頁圖片上找最大的人像區塊。
//!
//! 做法：縮成小圖 → 與頁面背景色差大的像素當作前景 → 做「開運算」去掉表格線與文字筆畫 →
//! 連通區塊中挑出大小、長寬比、填滿率都像人像的最大一塊 → 回原圖裁切（四周留一點邊）。

use image::{imageops::FilterType, DynamicImage, GenericImageView};

const WORK_WIDTH: u32 = 320;
/// 與背景色任一色版差距超過這個值才算前景。
const FOREGROUND_DIFF: i32 = 45;

fn median(mut values: Vec<u8>) -> u8 {
    values.sort_unstable();
    values[values.len() / 2]
}

/// 方形視窗內的前景像素數（積分圖）。
fn window_counts(mask: &[bool], w: usize, h: usize, k: usize) -> Vec<u32> {
    let mut integral = vec![0u32; (w + 1) * (h + 1)];
    for y in 0..h {
        let mut row = 0u32;
        for x in 0..w {
            row += mask[y * w + x] as u32;
            integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
        }
    }
    let half = k / 2;
    let mut counts = vec![0u32; w * h];
    for y in 0..h {
        for x in 0..w {
            let (x0, y0) = (x.saturating_sub(half), y.saturating_sub(half));
            let (x1, y1) = ((x + half + 1).min(w), (y + half + 1).min(h));
            counts[y * w + x] = integral[y1 * (w + 1) + x1] + integral[y0 * (w + 1) + x0] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0];
        }
    }
    counts
}

/// 回傳裁好的人像；找不到像人像的區塊時回傳 None。
pub fn find_portrait(page: &DynamicImage) -> Option<DynamicImage> {
    let (full_w, full_h) = page.dimensions();
    if full_w < 200 || full_h < 200 {
        return None;
    }
    let small = page.resize(WORK_WIDTH, WORK_WIDTH * 4, FilterType::Triangle).to_rgb8();
    let (w, h) = (small.width() as usize, small.height() as usize);

    // 背景色 = 邊框一圈像素的中位數（掃描底色可能偏灰）。
    let mut border: [Vec<u8>; 3] = [Vec::new(), Vec::new(), Vec::new()];
    for y in 0..h {
        for x in 0..w {
            if x < 3 || y < 3 || x + 3 >= w || y + 3 >= h {
                let p = small.get_pixel(x as u32, y as u32);
                for c in 0..3 {
                    border[c].push(p[c]);
                }
            }
        }
    }
    let background = [median(border[0].clone()) as i32, median(border[1].clone()) as i32, median(border[2].clone()) as i32];
    let mut mask: Vec<bool> = small
        .pixels()
        .map(|p| (0..3).any(|c| (p[c] as i32 - background[c]).abs() > FOREGROUND_DIFF))
        .collect();
    let covered = mask.iter().filter(|v| **v).count() as f32 / mask.len() as f32;
    if covered > 0.5 {
        return None; // 整頁都是底色或雜訊，沒有可靠的人像。
    }

    // 開運算：先侵蝕再膨脹，去掉比視窗細的表格線與文字筆畫。
    let k = (w / 60).max(3) | 1;
    let eroded: Vec<bool> = window_counts(&mask, w, h, k).iter().map(|c| *c as usize >= k * k).collect();
    // 侵蝕時視窗被邊界截斷的像素不算全滿，這是預期行為。
    let dilated: Vec<bool> = window_counts(&eroded, w, h, k).iter().map(|c| *c > 0).collect();
    mask = dilated;

    // 連通區塊。
    let mut seen = vec![false; w * h];
    let mut best: Option<(f32, usize, usize, usize, usize)> = None;
    let mut stack: Vec<usize> = Vec::new();
    for start in 0..w * h {
        if !mask[start] || seen[start] {
            continue;
        }
        let (mut min_x, mut min_y, mut max_x, mut max_y, mut area) = (w, h, 0usize, 0usize, 0usize);
        seen[start] = true;
        stack.push(start);
        while let Some(index) = stack.pop() {
            let (x, y) = (index % w, index / w);
            area += 1;
            min_x = min_x.min(x);
            max_x = max_x.max(x);
            min_y = min_y.min(y);
            max_y = max_y.max(y);
            let mut push = |nx: usize, ny: usize| {
                let n = ny * w + nx;
                if mask[n] && !seen[n] {
                    seen[n] = true;
                    stack.push(n);
                }
            };
            if x > 0 { push(x - 1, y); }
            if x + 1 < w { push(x + 1, y); }
            if y > 0 { push(x, y - 1); }
            if y + 1 < h { push(x, y + 1); }
        }
        let (bw, bh) = ((max_x - min_x + 1) as f32, (max_y - min_y + 1) as f32);
        let area_share = area as f32 / (w * h) as f32;
        let aspect = bw / bh;
        let fill = area as f32 / (bw * bh);
        let touches_edge = min_x <= 1 || min_y <= 1 || max_x + 2 >= w || max_y + 2 >= h;
        if (0.02..=0.45).contains(&area_share) && bw >= w as f32 * 0.10 && bh >= h as f32 * 0.12 && (0.3..=1.25).contains(&aspect) && fill >= 0.3 && !touches_edge {
            let score = area as f32;
            if best.map_or(true, |b| score > b.0) {
                best = Some((score, min_x, min_y, max_x, max_y));
            }
        }
    }

    let (_, min_x, min_y, max_x, max_y) = best?;
    let scale_x = full_w as f32 / w as f32;
    let scale_y = full_h as f32 / h as f32;
    let (bw, bh) = ((max_x - min_x + 1) as f32 * scale_x, (max_y - min_y + 1) as f32 * scale_y);
    let (pad_x, pad_y) = (bw * 0.05, bh * 0.04);
    let left = ((min_x as f32 * scale_x) - pad_x).max(0.0) as u32;
    let top = ((min_y as f32 * scale_y) - pad_y).max(0.0) as u32;
    let right = (((max_x + 1) as f32 * scale_x) + pad_x).min(full_w as f32) as u32;
    let bottom = (((max_y + 1) as f32 * scale_y) + pad_y).min(full_h as f32) as u32;
    if right <= left || bottom <= top {
        return None;
    }
    Some(page.crop_imm(left, top, right - left, bottom - top))
}
