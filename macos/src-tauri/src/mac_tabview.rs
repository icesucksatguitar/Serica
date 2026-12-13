//! What Serica changes on a tab's WKWebView itself. The methods are replaced
//! once on wry's view class, never on a live view: giving a live view another
//! class breaks AppKit's key-value observing and crashes macOS 26. The
//! interface's own view shares that class, so each method leaves views that
//! aren't pages to the original.
//!
//! * keys: Serica's shortcuts are taken before the page (like the Windows
//!   build's accelerator handler); every other key equivalent goes to the
//!   page first and then the menu bar, as in Safari (wry's child views would
//!   send every Command key straight to the menu bar, past the page);
//! * right-click: WebKit's menu becomes Serica's (see `webview_mac::menu`);
//! * holes: where UI shows through the page (`clip_mac`), the page neither
//!   takes clicks, scrolls nor hover, so the UI beneath gets them.

use crate::app::Shortcut;
use crate::mac_keys::{shortcut_for, Key};
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
use objc2::{msg_send, sel, ClassType};
use objc2_app_kit::{NSEvent, NSMenu, NSView};
use objc2_foundation::NSPoint;
use objc2_web_kit::WKWebView;
use std::cell::Cell;
use std::sync::OnceLock;

/// The methods Serica's replaced, in the order `adopt` lists them.
static ORIGINAL: OnceLock<[Imp; 6]> = OnceLock::new();

/// Calls the method Serica's `$i`th one replaced.
macro_rules! original {
    ($i:expr, fn($($t:ty),*) -> $r:ty, $($a:expr),*) => {{
        let imp = ORIGINAL.get().expect("installed with the original methods")[$i];
        // SAFETY: the implementation of the same selector, so the same signature.
        let f: extern "C-unwind" fn($($t),*) -> $r = unsafe { std::mem::transmute(imp) };
        f($($a),*)
    }};
}

thread_local! {
    /// Timestamp of the last Escape reported, so WebKit re-sending an
    /// unhandled key event doesn't report it twice.
    static LAST_ESC: Cell<f64> = const { Cell::new(-1.0) };
}

fn key_of(event: &NSEvent) -> (u16, String, u64) {
    let code = event.keyCode();
    let chars = event.charactersIgnoringModifiers().map(|s| s.to_string().to_lowercase()).unwrap_or_default();
    let flags = event.modifierFlags().0 as u64;
    (code, chars, flags)
}

fn shortcut_of(event: &NSEvent) -> Option<Shortcut> {
    let (code, chars, flags) = key_of(event);
    shortcut_for(Key { code, chars: &chars, flags })
}

fn dispatch(sc: Shortcut, event: &NSEvent) {
    if event.isARepeat() && !matches!(sc, Shortcut::CycleTab(_)) {
        return;
    }
    if let Some(app) = crate::app::global() {
        app.shortcut(sc);
    }
}

/// Whether the view (or a view inside it) has keyboard focus.
fn is_focused(view: &NSView) -> bool {
    let Some(window) = view.window() else { return false };
    let Some(first) = window.firstResponder() else { return false };
    if std::ptr::eq(&*first as *const _ as *const AnyObject, view as *const NSView as *const AnyObject) {
        return true;
    }
    first.downcast_ref::<NSView>().is_some_and(|v| v.isDescendantOf(view))
}

extern "C-unwind" fn perform_key_equivalent(ptr: *mut NSView, sel: Sel, event_ptr: *mut NSEvent) -> Bool {
    let this = unsafe { &*ptr };
    let event = unsafe { &*event_ptr };
    if !crate::webview_mac::is_page(this) {
        return original!(0, fn(*mut NSView, Sel, *mut NSEvent) -> Bool, ptr, sel, event_ptr);
    }
    if !is_focused(this) {
        return Bool::NO;
    }
    if let Some(sc) = shortcut_of(event) {
        if !matches!(sc, Shortcut::Escape) {
            dispatch(sc, event);
            return Bool::YES;
        }
    }
    // The page first; WebKit hands keys the page doesn't use to the menu bar.
    unsafe { msg_send![super(this, WKWebView::class()), performKeyEquivalent: event] }
}

extern "C-unwind" fn key_down(ptr: *mut NSView, sel: Sel, event_ptr: *mut NSEvent) {
    let event = unsafe { &*event_ptr };
    match shortcut_of(event).filter(|_| crate::webview_mac::is_page(unsafe { &*ptr })) {
        Some(Shortcut::Escape) => {
            // Escape still reaches the page (closing its own dialogs).
            let t = event.timestamp();
            if LAST_ESC.with(|l| l.replace(t)) != t {
                dispatch(Shortcut::Escape, event);
            }
        }
        Some(sc) => {
            dispatch(sc, event);
            return;
        }
        None => {}
    }
    original!(1, fn(*mut NSView, Sel, *mut NSEvent) -> (), ptr, sel, event_ptr);
}

extern "C-unwind" fn will_open_menu(ptr: *mut NSView, sel: Sel, menu_ptr: *mut NSMenu, event_ptr: *mut NSEvent) {
    let this = unsafe { &*ptr };
    let menu = unsafe { &*menu_ptr };
    let event = unsafe { event_ptr.as_ref() };
    if let Some(wk) = this.downcast_ref::<WKWebView>().filter(|_| crate::webview_mac::is_page(this)) {
        crate::webview_mac::menu::handle_context_menu(wk, menu, event);
    }
    original!(2, fn(*mut NSView, Sel, *mut NSMenu, *mut NSEvent) -> (), ptr, sel, menu_ptr, event_ptr);
}

extern "C-unwind" fn hit_test(ptr: *mut NSView, sel: Sel, point: NSPoint) -> *mut NSView {
    let this = unsafe { &*ptr };
    let hit = original!(3, fn(*mut NSView, Sel, NSPoint) -> *mut NSView, ptr, sel, point);
    if hit.is_null() {
        return hit;
    }
    // `point` is in the superview's coordinates.
    let superview = unsafe { this.superview() };
    let local = this.convertPoint_fromView(point, superview.as_deref());
    if crate::clip_mac::in_hole(this, local) {
        return std::ptr::null_mut();
    }
    hit
}

/// Pointer moves inside a hole belong to the UI beneath: the page must not
/// show hover effects or set the cursor there.
extern "C-unwind" fn mouse_moved(ptr: *mut NSView, sel: Sel, event_ptr: *mut NSEvent) {
    let this = unsafe { &*ptr };
    let event = unsafe { &*event_ptr };
    let local = this.convertPoint_fromView(event.locationInWindow(), None);
    if crate::clip_mac::in_hole(this, local) {
        return;
    }
    original!(4, fn(*mut NSView, Sel, *mut NSEvent) -> (), ptr, sel, event_ptr);
}

extern "C-unwind" fn cursor_update(ptr: *mut NSView, sel: Sel, event_ptr: *mut NSEvent) {
    let this = unsafe { &*ptr };
    let event = unsafe { &*event_ptr };
    let local = this.convertPoint_fromView(event.locationInWindow(), None);
    if crate::clip_mac::in_hole(this, local) {
        return;
    }
    original!(5, fn(*mut NSView, Sel, *mut NSEvent) -> (), ptr, sel, event_ptr);
}

/// Puts Serica's methods on the class of a tab's WKWebView (wry's), once.
/// Main thread.
pub fn adopt(wk: &WKWebView) {
    if ORIGINAL.get().is_some() {
        return;
    }
    // `-class`, not the object's isa: key-value observing hides a class of its own there.
    let class: *const AnyClass = unsafe { msg_send![wk, class] };
    let class = unsafe { &*class };
    if class == WKWebView::class() {
        tracing::warn!("page views are plain WKWebViews: no page shortcuts, menu or click-through");
        return;
    }
    // SAFETY: each function has the signature of the selector it is paired with.
    let ours: [(Sel, Imp); 6] = unsafe {
        use std::mem::transmute;
        [
            (sel!(performKeyEquivalent:), transmute::<extern "C-unwind" fn(*mut NSView, Sel, *mut NSEvent) -> Bool, Imp>(perform_key_equivalent)),
            (sel!(keyDown:), transmute::<extern "C-unwind" fn(*mut NSView, Sel, *mut NSEvent), Imp>(key_down)),
            (sel!(willOpenMenu:withEvent:), transmute::<extern "C-unwind" fn(*mut NSView, Sel, *mut NSMenu, *mut NSEvent), Imp>(will_open_menu)),
            (sel!(hitTest:), transmute::<extern "C-unwind" fn(*mut NSView, Sel, NSPoint) -> *mut NSView, Imp>(hit_test)),
            (sel!(mouseMoved:), transmute::<extern "C-unwind" fn(*mut NSView, Sel, *mut NSEvent), Imp>(mouse_moved)),
            (sel!(cursorUpdate:), transmute::<extern "C-unwind" fn(*mut NSView, Sel, *mut NSEvent), Imp>(cursor_update)),
        ]
    };
    let methods = ours.map(|(sel, _)| class.instance_method(sel).expect("every NSView has it"));
    let _ = ORIGINAL.set(methods.map(|m| m.implementation()));
    for ((sel, imp), method) in ours.into_iter().zip(methods) {
        // SAFETY: a live class and the method's own type encoding.
        unsafe {
            objc2::ffi::class_replaceMethod(class as *const AnyClass as *mut AnyClass, sel, imp, objc2::ffi::method_getTypeEncoding(method));
        }
    }
}
