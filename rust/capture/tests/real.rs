//! The bindings against the real libpcap, where reaching them opens nothing: settings are stored
//! on a handle of `nosuch0` that never activates, as no such interface exists.

use capture::ffi::load;
use capture::pcap::{IF_LOOPBACK, NO_SUCH_DEVICE, PERM_DENIED, Pcap, Setting};
use std::ffi::OsStr;

#[test]
fn libpcap_loads_and_names_itself() {
    let pcap = load(None).unwrap();
    assert!(pcap.version().starts_with("libpcap version"), "{}", pcap.version());
    assert_eq!(pcap.link_name(1).as_deref(), Some("EN10MB"));
    assert_eq!(pcap.link_name(0x7fff_0000), None);
    let error = load(Some(OsStr::new("/nonexistent/libpcap.so"))).err().unwrap();
    assert!(error.contains("/nonexistent/libpcap.so") && error.contains("MASSCAN_LIBPCAP"));
}

#[test]
fn the_list_has_a_loopback_interface() {
    let (code, _, list) = load(None).unwrap().devices();
    assert_eq!(code, 0);
    assert!(list.iter().any(|d| d.flags & IF_LOOPBACK != 0), "{list:?}");
}

#[test]
fn a_handle_takes_every_setting_and_an_interface_that_is_not_there_is_not_opened() {
    let pcap = load(None).unwrap();
    let mut handle = pcap.create(c"nosuch0").unwrap();
    let settings = [
        Setting::Snaplen(65535),
        Setting::Promiscuous(false),
        Setting::Timeout(100),
        Setting::Buffer(1 << 20),
        Setting::Immediate(true),
    ];
    for setting in settings {
        assert_eq!(handle.set(setting), 0, "{setting:?}");
    }
    // A precision the interface type may not have is refused with its own code.
    assert!([0, -12].contains(&handle.set(Setting::Precision(1))));
    let code = handle.activate();
    assert!([NO_SUCH_DEVICE, PERM_DENIED].contains(&code), "{code}: {}", handle.error());
    assert!(!handle.error().is_empty());
}
