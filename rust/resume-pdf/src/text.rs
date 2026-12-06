//! 文字層擷取：把同一列的文字區塊依 x 座標排好，列與列之間用換行分隔。
//! 輸出格式與舊版 pdfjs 實作相同，前端的欄位辨識邏輯不用改。

use pdf_oxide::PdfDocument;

struct Piece {
    y: f32,
    x: f32,
    size: f32,
    text: String,
}

pub fn page_text(doc: &PdfDocument, page: usize) -> Result<String, String> {
    let spans = doc.extract_spans(page).map_err(|e| e.to_string())?;
    let mut pieces: Vec<Piece> = spans
        .into_iter()
        .filter(|span| !span.text.trim().is_empty())
        .map(|span| Piece { y: span.bbox.y, x: span.bbox.x, size: span.font_size.max(1.0), text: span.text })
        .collect();
    // PDF 座標由下往上：y 大的在頁面上方，先輸出。
    pieces.sort_by(|a, b| b.y.partial_cmp(&a.y).unwrap_or(std::cmp::Ordering::Equal));

    let mut lines: Vec<(f32, f32, Vec<Piece>)> = Vec::new();
    for piece in pieces {
        let tolerance = (piece.size * 0.45).max(2.0);
        match lines.last_mut() {
            Some((line_y, line_size, items)) if (*line_y - piece.y).abs() <= tolerance.max(*line_size * 0.45) => {
                *line_size = line_size.max(piece.size);
                items.push(piece);
            }
            _ => lines.push((piece.y, piece.size, vec![piece])),
        }
    }
    let rendered: Vec<String> = lines
        .into_iter()
        .map(|(_, _, mut items)| {
            items.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));
            items.into_iter().map(|item| item.text.trim().to_string()).collect::<Vec<_>>().join(" ")
        })
        .collect();
    Ok(rendered.join("\n"))
}
