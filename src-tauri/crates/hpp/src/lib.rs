//! HGhub Plugin Protocol host. No content providers or upstream-specific code.
mod content;
pub mod capabilities;
pub mod error;
mod forms;
pub mod ipc;
pub mod library;
pub mod manager;
pub mod media;
pub mod model;
mod native;
mod network;
pub mod proxy;
pub mod network_policy;
mod resolver_preferences;
mod runtime;
mod store;
pub mod web_login;
pub mod wire;

pub use error::{PluginError, Result};
pub use manager::PluginManager;

static DIAG_LOGS: once_cell::sync::Lazy<std::sync::Mutex<std::collections::VecDeque<String>>> =
    once_cell::sync::Lazy::new(|| std::sync::Mutex::new(std::collections::VecDeque::with_capacity(80)));

pub fn recent_diag_logs() -> Vec<String> {
    DIAG_LOGS.lock().map(|g| g.iter().cloned().collect()).unwrap_or_default()
}

fn push_diag_log(msg: &str) {
    if let Ok(mut g) = DIAG_LOGS.lock() {
        if g.len() >= 80 {
            g.pop_front();
        }
        g.push_back(msg.to_string());
    }
}

#[cfg(target_os = "ios")]
pub(crate) fn diag_log(msg: &str) {
    push_diag_log(msg);
    use core_foundation::base::TCFType;
    use core_foundation::string::{CFString, CFStringRef};
    #[link(name = "Foundation", kind = "framework")]
    extern "C" {
        fn NSLog(format: CFStringRef, ...);
    }
    let fmt = CFString::new("[YF] %@");
    let body = CFString::new(msg);
    unsafe { NSLog(fmt.as_concrete_TypeRef(), body.as_concrete_TypeRef()); }
}
#[cfg(not(target_os = "ios"))]
pub(crate) fn diag_log(msg: &str) {
    push_diag_log(msg);
    eprintln!("[YF] {msg}");
}
