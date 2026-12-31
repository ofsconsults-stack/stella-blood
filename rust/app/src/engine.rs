//! Loads the Blood core and the llama.cpp engines. The types mirror `core/engine/stella_core.h` and
//! `core/engine/stella_engine.h`; the version numbers guard against using a library that differs.

use libloading::{Library, library_filename};
use std::ffi::{CStr, CString, c_char};
use std::fs::File;
use std::path::Path;

const CORE_ABI: u32 = 2;
const ENGINE_ABI: u32 = 2;

pub const STOP_CANCELLED: u32 = 3;
pub const STOP_CONTEXT_FULL: u32 = 4;
pub const STOP_ERROR: u32 = 5;
const PLAN_REFUSE: u32 = 2;

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct ModelInfo {
    file_bytes: u64,
    kv_bytes_per_token: u64,
    ctx_train: u32,
    is_k2: u32,
}

#[repr(C)]
#[derive(Default)]
struct LoadPlan {
    need_bytes: u64,
    action: u32,
    ctx: u32,
}

#[repr(C)]
pub struct GenParams {
    pub max_tokens: u32,
    pub seed: u32,
    pub temperature: f32,
    pub top_p: f32,
    pub top_k: i32,
}

#[repr(C)]
#[derive(Default)]
pub struct GenStats {
    pub prompt_tokens: u32,
    pub generated_tokens: u32,
    pub stop: u32,
    pub error: i32,
}

#[repr(C)]
struct Calls {
    begin: u64,
    next: u64,
    show: u64,
}

type Begin = unsafe extern "C" fn(u64, *const u8, usize, *const GenParams) -> i32;
type Next = unsafe extern "C" fn(u64, *mut u8, usize) -> i32;

#[repr(C)]
struct EngineTable {
    abi: u32,
    _name: *const c_char,
    open: unsafe extern "C" fn(*const c_char, u32, u32, i32) -> u64,
    close: unsafe extern "C" fn(u64),
    chat_template: unsafe extern "C" fn(u64) -> *const c_char,
    bos: unsafe extern "C" fn(u64) -> *const c_char,
    begin: Begin,
    next: Next,
    cancel: unsafe extern "C" fn(u64),
}

// SAFETY: the table is a constant. Its functions may be called from any thread, one at a time per
// model, which `&mut Model` ensures. `cancel` may be called at any time.
unsafe impl Sync for EngineTable {}

type Generate = unsafe extern "C" fn(
    *const Calls,
    u64,
    *const u8,
    usize,
    *const u8,
    usize,
    *const GenParams,
    u64,
    *mut GenStats,
) -> u32;

struct Core {
    inspect: unsafe extern "C" fn(*const u8, usize, *mut ModelInfo) -> u32,
    route: unsafe extern "C" fn(*const ModelInfo, u32) -> u32,
    plan_load: unsafe extern "C" fn(*const ModelInfo, u32, u64, u64, *mut LoadPlan),
    generate: Generate,
    last_trap: unsafe extern "C" fn() -> i32,
}

fn function<T: Copy>(library: &Library, name: &str) -> Result<T, String> {
    // SAFETY: every caller asks for the type that the headers declare for this name.
    unsafe { library.get::<T>(name.as_bytes()) }
        .map(|symbol| *symbol)
        .map_err(|_| format!("Stella's engine has no function \"{name}\". Reinstall Stella."))
}

/// Libraries stay loaded until the app ends, so function pointers from them stay valid.
fn load(folder: &Path, name: &str) -> Result<&'static Library, String> {
    let path = folder.join(library_filename(name));
    // SAFETY: the libraries come with the app and have no unusual start-up code.
    let library = unsafe { Library::new(&path) }
        .map_err(|error| format!("Stella's engine could not be loaded from {}: {error}", path.display()))?;
    Ok(Box::leak(Box::new(library)))
}

/// Most phones since 2018 can multiply small numbers four at a time, which makes replies much faster.
/// The library for them would crash on older ones.
fn upstream(folder: &Path) -> &'static str {
    const FAST: &str = "stella_engine_upstream_dotprod";
    #[cfg(target_arch = "aarch64")]
    let able = std::arch::is_aarch64_feature_detected!("dotprod") && std::arch::is_aarch64_feature_detected!("fp16");
    #[cfg(not(target_arch = "aarch64"))]
    let able = false;
    if able && folder.join(library_filename(FAST)).exists() { FAST } else { "stella_engine_upstream" }
}

#[repr(C)]
#[derive(Default)]
struct Turn {
    state: u32,
    speech_ms: u32,
    silence_ms: u32,
    sentence: u32,
}

/// The rules of `core/turns.blood` for one conversation.
pub fn turns(folder: &Path) -> Result<stella_voice::Turn, String> {
    let step: unsafe extern "C" fn(*mut Turn, u32, f32, u32) -> u32 = function(load(folder, "stella_core")?, "stella_turn_step")?;
    let mut turn = Turn::default();
    // SAFETY: the core only changes the turn it is given.
    Ok(Box::new(move |event, value, ms| unsafe { step(&mut turn, event, value, ms) }))
}

#[repr(C)]
pub struct Device {
    pub id: u64,
    pub free_bytes: u64,
    pub abilities: u64,
    pub tokens_per_second: u32,
    pub battery_percent: u32,
    pub flags: u32,
    pub running_tasks: u32,
}

#[repr(C)]
#[derive(Default)]
pub struct Task {
    pub need_bytes: u64,
    pub abilities: u64,
    pub transfer_bytes: u64,
    pub heavy: u32,
    pub reserved: u32,
}

#[repr(C)]
pub struct Claim {
    pub device: u64,
    pub until_ms: u64,
    pub attempt: u32,
    pub state: u32,
}

/// The rules of `core/link.blood`.
#[derive(Clone, Copy)]
pub struct LinkRules {
    may_share: unsafe extern "C" fn(u32, u32, u32) -> u32,
    pick: unsafe extern "C" fn(*const Device, usize, *const Task, u64) -> u64,
    claim: unsafe extern "C" fn(*mut Claim, u64, u64, u64) -> u32,
    finish: unsafe extern "C" fn(*mut Claim, u64, u32) -> u32,
}

pub fn link_rules(folder: &Path) -> Result<LinkRules, String> {
    static RULES: std::sync::OnceLock<LinkRules> = std::sync::OnceLock::new();
    if let Some(rules) = RULES.get() {
        return Ok(*rules);
    }
    let core = load(folder, "stella_core")?;
    let rules = LinkRules {
        may_share: function(core, "stella_link_may_share")?,
        pick: function(core, "stella_link_pick_device")?,
        claim: function(core, "stella_link_claim")?,
        finish: function(core, "stella_link_finish")?,
    };
    Ok(*RULES.get_or_init(|| rules))
}

// SAFETY of all four: the pointers are valid during the call, and the types have the layouts of stella_core.h.
impl LinkRules {
    pub fn may_share(&self, kind: u32, mine: u32, theirs: u32) -> bool {
        unsafe { (self.may_share)(kind, mine, theirs) == 1 }
    }
    /// The position of the best device. The first one is this device.
    pub fn pick(&self, devices: &[Device], task: &Task) -> Option<usize> {
        let best = unsafe { (self.pick)(devices.as_ptr(), devices.len(), task, 0) } as usize;
        (best < devices.len()).then_some(best)
    }
    pub fn claim(&self, claim: &mut Claim, device: u64, now_ms: u64, for_ms: u64) -> bool {
        unsafe { (self.claim)(claim, device, now_ms, for_ms) == 1 }
    }
    pub fn finish(&self, claim: &mut Claim, device: u64, attempt: u32) -> bool {
        unsafe { (self.finish)(claim, device, attempt) == 1 }
    }
}

impl Core {
    fn load(folder: &Path) -> Result<Core, String> {
        let library = load(folder, "stella_core")?;
        let abi: unsafe extern "C" fn() -> u32 = function(library, "stella_core_abi")?;
        // SAFETY: takes no arguments.
        if unsafe { abi() } != CORE_ABI {
            return Err("Stella's engine is from another version. Reinstall Stella.".into());
        }
        Ok(Core {
            inspect: function(library, "stella_inspect")?,
            route: function(library, "stella_route")?,
            plan_load: function(library, "stella_plan_load")?,
            generate: function(library, "stella_generate")?,
            last_trap: function(library, "blood_last_trap_code")?,
        })
    }

    /// Must follow every call into the core on the same thread.
    fn check(&self) -> Result<(), String> {
        // SAFETY: takes no arguments.
        match unsafe { (self.last_trap)() } {
            0 => Ok(()),
            code => Err(format!("Stella's engine failed with code {code}.")),
        }
    }
}

/// Stops a reply from another thread.
#[derive(Clone, Copy)]
pub struct Canceller {
    cancel: unsafe extern "C" fn(u64),
    handle: u64,
}

impl Canceller {
    /// The model must still be open.
    pub fn cancel(&self) {
        // SAFETY: the engine allows this call from any thread while the model is open.
        unsafe { (self.cancel)(self.handle) }
    }
}

pub struct Model {
    core: Core,
    engine: &'static EngineTable,
    handle: u64,
    pub ctx: u32,
    pub template: String,
    pub bos: String,
}

fn text(pointer: *const c_char) -> String {
    if pointer.is_null() {
        return String::new();
    }
    // SAFETY: the engine returns text that ends with a zero byte and lives as long as the model.
    unsafe { CStr::from_ptr(pointer) }.to_string_lossy().into_owned()
}

impl Model {
    pub fn open(folder: &Path, path: &Path, want_ctx: u32) -> Result<Model, String> {
        let core = Core::load(folder)?;
        let file = File::open(path).map_err(|error| format!("The model could not be opened: {error}"))?;
        let mut info = ModelInfo::default();
        {
            // SAFETY: the map is only read, and dropped before this block ends.
            let map = unsafe { memmap2::Mmap::map(&file) }
                .map_err(|error| format!("The model could not be read: {error}"))?;
            // SAFETY: the pointer and length describe the map, and `info` has the declared layout.
            let status = unsafe { (core.inspect)(map.as_ptr(), map.len(), &mut info) };
            core.check()?;
            if status != 0 {
                return Err("This file is not a complete GGUF model.".into());
            }
        }

        let fork = folder.join(library_filename("stella_engine_k2")).exists();
        // SAFETY: `info` has the declared layout.
        let use_fork = unsafe { (core.route)(&info, fork as u32) } == 1;
        core.check()?;

        let mut system = sysinfo::System::new()
            .map_err(|error| format!("Stella could not check how much memory is free: {error}"))?;
        system.refresh_memory();
        let free = system.available_memory();
        let mut plan = LoadPlan::default();
        // SAFETY: both structs have the declared layouts.
        unsafe { (core.plan_load)(&info, want_ctx, free, 0, &mut plan) };
        core.check()?;
        if plan.action == PLAN_REFUSE {
            let gib = |bytes: u64| bytes as f64 / 1_073_741_824.0;
            return Err(format!(
                "This model needs {:.1} GB of free memory, and there is {:.1} GB. Close other apps or choose a smaller model.",
                gib(plan.need_bytes),
                gib(free),
            ));
        }

        let library = load(folder, if use_fork { "stella_engine_k2" } else { upstream(folder) })?;
        let get: unsafe extern "C" fn() -> *const EngineTable = function(library, "stella_engine_get")?;
        // SAFETY: the table is a constant in a library that stays loaded.
        let engine = unsafe { &*get() };
        if engine.abi != ENGINE_ABI {
            return Err("Stella's engine is from another version. Reinstall Stella.".into());
        }
        let c_path = path.to_str().and_then(|p| CString::new(p).ok()).ok_or("The model's path has unusual characters.")?;
        // Phones have a few fast cores next to slow ones, and waiting for the slow ones costs more than they give.
        let threads = if cfg!(target_os = "android") {
            (std::thread::available_parallelism().map_or(4, usize::from) / 2).clamp(2, 4) as u32
        } else {
            sysinfo::System::physical_core_count().unwrap_or(2).clamp(1, 16) as u32
        };
        // SAFETY: the path ends with a zero byte.
        let handle = unsafe { (engine.open)(c_path.as_ptr(), plan.ctx, threads, 0) };
        if handle == 0 {
            return Err("llama.cpp could not load this model. It may be damaged, or of a kind that is too new.".into());
        }
        // SAFETY: the model is open.
        let (template, bos) = unsafe { (text((engine.chat_template)(handle)), text((engine.bos)(handle))) };
        Ok(Model { core, engine, handle, ctx: plan.ctx, template, bos })
    }

    pub fn canceller(&self) -> Canceller {
        Canceller { cancel: self.engine.cancel, handle: self.handle }
    }

    /// Runs one reply. `show` gets whole characters and returns false to stop.
    pub fn generate(
        &mut self,
        prompt: &str,
        stops: &[&str],
        params: &GenParams,
        mut show: impl FnMut(&str) -> bool,
    ) -> Result<GenStats, String> {
        extern "C" fn trampoline(context: u64, bytes: *const u8, len: usize) -> i32 {
            // SAFETY: `context` is the address of `show` below, which outlives the call to the core.
            // The core passes a valid buffer.
            let (show, bytes) = unsafe {
                (&mut *(context as usize as *mut &mut dyn FnMut(&str) -> bool), std::slice::from_raw_parts(bytes, len))
            };
            !show(&String::from_utf8_lossy(bytes)) as i32
        }
        let mut show: &mut dyn FnMut(&str) -> bool = &mut show;
        let calls = Calls {
            begin: self.engine.begin as usize as u64,
            next: self.engine.next as usize as u64,
            show: trampoline as extern "C" fn(u64, *const u8, usize) -> i32 as usize as u64,
        };
        let stops = stops.join("\0");
        let mut stats = GenStats::default();
        // SAFETY: all pointers are valid for the whole call, and `&mut self` keeps other replies out.
        unsafe {
            (self.core.generate)(
                &calls,
                self.handle,
                prompt.as_ptr(),
                prompt.len(),
                stops.as_ptr(),
                stops.len(),
                params,
                &mut show as *mut &mut dyn FnMut(&str) -> bool as usize as u64,
                &mut stats,
            );
        }
        self.core.check()?;
        Ok(stats)
    }
}

impl Drop for Model {
    fn drop(&mut self) {
        // SAFETY: nothing uses the handle after this. `Chat` drops its canceller first.
        unsafe { (self.engine.close)(self.handle) }
    }
}
