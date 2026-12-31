use serde::Serialize;
use sysinfo::{Disks, System};

#[derive(Serialize)]
pub struct Info {
    pub system: String,
    pub processor: String,
    pub cores: usize,
    /// Percent.
    pub processor_use: f32,
    pub memory: u64,
    pub memory_free: u64,
    /// Seconds.
    pub running_for: u64,
    pub disks: Vec<Disk>,
    /// The programs that use the most memory.
    pub programs: Vec<Program>,
}

#[derive(Serialize)]
pub struct Disk {
    pub name: String,
    pub size: u64,
    pub free: u64,
}

#[derive(Serialize)]
pub struct Program {
    pub name: String,
    pub memory: u64,
}

/// Takes a moment, because the use of the processor is measured between two points in time.
pub fn info() -> crate::Result<Info> {
    let problem = |error: sysinfo::Error| format!("The state of this computer can't be read: {error}");
    let mut system = System::new_all().map_err(problem)?;
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    system.refresh_cpu_usage();
    let mut programs: Vec<Program> = Vec::new();
    // One program often runs as many processes.
    for process in system.processes().values() {
        let name = process.name().to_string_lossy();
        match programs.iter_mut().find(|program| program.name == name) {
            Some(program) => program.memory += process.memory(),
            None => programs.push(Program { name: name.into(), memory: process.memory() }),
        }
    }
    programs.sort_by_key(|program| std::cmp::Reverse(program.memory));
    programs.truncate(8);
    let disks = Disks::new_with_refreshed_list().map_err(problem)?;
    Ok(Info {
        system: System::long_os_version().unwrap_or_default(),
        processor: system.cpus().first().map(|cpu| cpu.brand().trim().to_string()).unwrap_or_default(),
        cores: system.cpus().len(),
        processor_use: system.global_cpu_usage(),
        memory: system.total_memory(),
        memory_free: system.available_memory(),
        running_for: System::uptime().unwrap_or_default(),
        disks: disks
            .list()
            .iter()
            .filter(|disk| disk.total_space() > 0)
            .map(|disk| Disk { name: disk.mount_point().display().to_string(), size: disk.total_space(), free: disk.available_space() })
            .collect(),
        programs,
    })
}

#[test]
fn this_computer_has_memory_and_programs() {
    let info = info().unwrap();
    assert!(info.memory > info.memory_free && info.memory_free > 0 && info.cores > 0);
    assert!(!info.programs.is_empty());
}
