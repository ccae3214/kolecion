//! 第 1 頁履歷照片：先找內嵌的人像比例圖片；沒有再用渲染後的頁面裁出同樣位置。
//! 篩選條件沿用舊版 pdfjs 實作，結果輸出為最大 600x800 的 JPEG data URL。

use base64::Engine;
use image::{imageops::FilterType, DynamicImage, ImageFormat, Rgb, RgbImage};
use pdf_oxide::rendering::{render_page, RenderOptions};
use pdf_oxide::PdfDocument;
use std::io::Cursor;

struct Candidate {
    /// 圖片在頁面上的顯示位置（PDF 座標，單位 pt）。
    bbox: (f32, f32, f32, f32),
    score: f32,
    embedded: Option<DynamicImage>,
}

pub fn extract(doc: &PdfDocument) -> Option<String> {
    let (x0, y0, x1, y1) = doc.get_page_media_box(0).ok()?;
    let (page_w, page_h) = ((x1 - x0).abs(), (y1 - y0).abs());
    if page_w < 1.0 || page_h < 1.0 {
        return None;
    }
    let images = doc.extract_images(0).ok()?;

    let mut embedded: Vec<Candidate> = Vec::new();
    let mut shown: Vec<Candidate> = Vec::new();
    // 接近整頁的圖片（整頁掃描檔）：不當照片，但最後可在上面找人像。
    let mut full_page: Option<DynamicImage> = None;
    for image in &images {
        let (w, h) = (image.width() as f32, image.height() as f32);
        let aspect = w / h.max(1.0);
        let bbox = image.bbox().map(|rect| (rect.x, rect.y, rect.width, rect.height));
        if let Some((_, _, bw, bh)) = bbox {
            // 顯示尺寸接近整頁的是背景或掃描底圖，不是照片。
            if bw > page_w * 0.72 && bh > page_h * 0.72 {
                if full_page.is_none() {
                    full_page = image.to_dynamic_image().ok();
                }
                continue;
            }
            let area = (bw * bh) / (page_w * page_h);
            let display_aspect = bw / bh.max(1.0);
            if area >= 0.012 && area <= 0.38 && display_aspect >= 0.38 && display_aspect <= 1.15 {
                shown.push(Candidate { bbox: (bw, bh, bbox.unwrap().0, bbox.unwrap().1), score: area * if display_aspect < 0.85 { 1.15 } else { 1.0 }, embedded: None });
            }
        }
        if w >= 160.0 && h >= 200.0 && (0.42..=1.15).contains(&aspect) {
            let score = w * h * if aspect < 0.58 { 0.85 } else { 1.0 };
            if let Ok(decoded) = image.to_dynamic_image() {
                embedded.push(Candidate { bbox: (0.0, 0.0, 0.0, 0.0), score, embedded: Some(decoded) });
            }
        }
    }

    embedded.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    if let Some(best) = embedded.into_iter().next().and_then(|c| c.embedded) {
        if let Some(url) = encode(best, 86) {
            return Some(url);
        }
    }

    // 退路：渲染頁面，依圖片顯示位置裁切（涵蓋 JBIG2/特殊編碼而無法直接解碼的圖片）。
    shown.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    let Some(best) = shown.into_iter().next() else {
        // 沒有任何獨立的照片圖片：若第 1 頁是整頁掃描圖，就在掃描圖上找人像區塊。
        return full_page.and_then(|page| crate::scan_photo::find_portrait(&page)).and_then(|portrait| encode(portrait, 88));
    };
    let (bw, bh, left, bottom) = best.bbox;
    let rendered = render_page(doc, 0, &RenderOptions::with_dpi(144)).ok()?;
    let page_image = image::load_from_memory(rendered.as_bytes()).ok()?;
    let scale = page_image.width() as f32 / page_w;
    let px = ((left - x0) * scale).max(0.0) as u32;
    // 渲染圖原點在左上，PDF 座標原點在左下。
    let py = ((page_h - (bottom - y0) - bh) * scale).max(0.0) as u32;
    let (cw, ch) = ((bw * scale) as u32, (bh * scale) as u32);
    if cw < 40 || ch < 55 || px >= page_image.width() || py >= page_image.height() {
        return None;
    }
    let cw = cw.min(page_image.width() - px);
    let ch = ch.min(page_image.height() - py);
    encode(page_image.crop_imm(px, py, cw, ch), 88)
}

fn encode(image: DynamicImage, quality: u8) -> Option<String> {
    let rgba = image.to_rgba8();
    let (w, h) = (rgba.width(), rgba.height());
    if w == 0 || h == 0 {
        return None;
    }
    // 透明區域鋪白底，JPEG 不支援 alpha。
    let mut flat = RgbImage::from_pixel(w, h, Rgb([255, 255, 255]));
    for (x, y, pixel) in rgba.enumerate_pixels() {
        let alpha = pixel[3] as f32 / 255.0;
        let blend = |value: u8| (value as f32 * alpha + 255.0 * (1.0 - alpha)).round() as u8;
        flat.put_pixel(x, y, Rgb([blend(pixel[0]), blend(pixel[1]), blend(pixel[2])]));
    }
    let scale = (600.0 / w as f32).min(800.0 / h as f32).min(1.0);
    let out = if scale < 1.0 {
        DynamicImage::ImageRgb8(flat).resize_exact(((w as f32 * scale).round() as u32).max(1), ((h as f32 * scale).round() as u32).max(1), FilterType::Lanczos3)
    } else {
        DynamicImage::ImageRgb8(flat)
    };
    let mut buffer = Cursor::new(Vec::new());
    let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buffer, quality);
    out.write_with_encoder(encoder).ok()?;
    let _ = ImageFormat::Jpeg;
    Some(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(buffer.into_inner())))
}
