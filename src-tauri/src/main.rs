#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use tauri::Manager;

/// 画面から送られたバイト列をそのままファイルに書く（PDF・画像・動画・プロジェクト）。
/// 書き先は X-Path ヘッダー（URL エンコード済み）で受け取る。
#[tauri::command]
fn write_file(request: tauri::ipc::Request) -> Result<(), String> {
    let path = request
        .headers()
        .get("x-path")
        .ok_or("書き先が指定されていません")?
        .to_str()
        .map_err(|e| e.to_string())?;
    let path = decode(path)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("中身がバイト列ではありません".into());
    };
    if let Some(dir) = PathBuf::from(&path).parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(&path, bytes).map_err(|e| format!("{path} に書けませんでした: {e}"))
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("{path} を読めませんでした: {e}"))
}

fn autosave_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("autosave.sbd"))
}

/// 作業中のプロジェクトを自動で控えておく（次に開いたとき続きから）。
#[tauri::command]
fn autosave(app: tauri::AppHandle, json: String) -> Result<(), String> {
    let path = autosave_path(&app)?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_autosave(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = autosave_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(&path).map(Some).map_err(|e| e.to_string())
}

fn decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).map_err(|e| e.to_string())?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![write_file, read_text, autosave, load_autosave])
        .run(tauri::generate_context!())
        .expect("StoryBoard の起動に失敗しました");
}

#[cfg(test)]
mod tests {
    use super::decode;
    #[test]
    fn decodes_japanese_path() {
        assert_eq!(decode("C%3A%5C%E7%B5%B5.pdf").unwrap(), "C:\\絵.pdf");
        assert_eq!(decode("abc").unwrap(), "abc");
    }
}
