pub mod desktop;
pub mod json_io;
pub mod locales;
pub mod services;
pub mod updater;

use std::{
    env, fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
#[cfg(target_os = "macos")]
use tauri::Emitter;
use tauri::Manager;

fn markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("md") || s.eq_ignore_ascii_case("markdown"))
}

#[tauri::command]
fn take_startup_file(state: tauri::State<'_, Mutex<Option<PathBuf>>>) -> Option<PathBuf> {
    state.lock().ok()?.take()
}

#[tauri::command]
fn read_external_file(app: tauri::AppHandle, path: PathBuf) -> Result<String, String> {
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let theme = path
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("css"));
    if !markdown(&path) && !theme {
        return Err("请选择 Markdown 或 CSS 文件".into());
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    if markdown(&path) {
        if let Some(parent) = path.parent() {
            app.asset_protocol_scope()
                .allow_directory(parent, true)
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(content)
}

#[tauri::command]
fn save_external_file(path: PathBuf, content: String) -> Result<(), String> {
    if !markdown(&path) {
        return Err("文件名必须以 .md 或 .markdown 结尾".into());
    }
    let path = if path.exists() {
        path.canonicalize().map_err(|e| e.to_string())?
    } else {
        path
    };
    let parent = path.parent().ok_or("无效的文件路径")?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    if let Ok(meta) = fs::metadata(&path) {
        tmp.as_file()
            .set_permissions(meta.permissions())
            .map_err(|e| e.to_string())?;
    }
    tmp.write_all(content.as_bytes())
        .map_err(|e| e.to_string())?;
    tmp.as_file().sync_all().map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

fn cli_version_or_help_requested() -> bool {
    env::args().any(|arg| matches!(arg.as_str(), "--version" | "-V" | "--help" | "-h"))
}

#[cfg(windows)]
fn ensure_console() {
    use windows_sys::Win32::System::Console::{AllocConsole, AttachConsole, ATTACH_PARENT_PROCESS};

    unsafe {
        if AttachConsole(ATTACH_PARENT_PROCESS) == 0 {
            let _ = AllocConsole();
        }
    }
}

#[cfg(not(windows))]
fn ensure_console() {}

fn flush_attached_console_stdout() {
    let _ = std::io::stdout().flush();
}

fn print_cli_version() {
    let _ = writeln!(
        std::io::stdout(),
        "floral-notepaper {}",
        env!("CARGO_PKG_VERSION")
    );
    flush_attached_console_stdout();
}

fn print_cli_help() {
    let _ = writeln!(
        std::io::stdout(),
        "floral-notepaper {}\nFloral Notepaper - Markdown editor\n\nUSAGE:\n    floral-notepaper [OPTIONS] [FILE.md]\n\nOPTIONS:\n    -V, --version\n            Print version\n    -h, --help\n            Print help",
        env!("CARGO_PKG_VERSION"),
    );
    flush_attached_console_stdout();
}

pub fn try_exit_for_cli_version_or_help() {
    if !cli_version_or_help_requested() {
        return;
    }

    ensure_console();

    let wants_version = env::args().any(|arg| arg == "--version" || arg == "-V");
    let wants_help = env::args().any(|arg| arg == "--help" || arg == "-h");

    if wants_version {
        print_cli_version();
        std::process::exit(0);
    }

    if wants_help {
        print_cli_help();
        std::process::exit(0);
    }

    std::process::exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup = env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .find(|p| markdown(p))
        .map(|p| env::current_dir().unwrap_or_default().join(p));
    tauri::Builder::default()
        .manage(Mutex::new(startup))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            take_startup_file,
            read_external_file,
            save_external_file
        ])
        .build(tauri::generate_context!())
        .expect("error while building Markdown editor")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                if let Some(path) = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .find(|p| markdown(p))
                {
                    *_app.state::<Mutex<Option<PathBuf>>>().lock().unwrap() = Some(path);
                    let _ = _app.emit("document-opened", ());
                }
            }
        });
}
