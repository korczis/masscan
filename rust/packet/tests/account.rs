use packet::account::{Account, set_aside};

#[test]
fn admission_keeps_both_limits() {
    let mut a = Account::new(2, 10);
    assert!(a.admit(4) && a.admit(6));
    assert!(!a.admit(0), "no third item");
    a.release(6);
    assert!(!a.admit(7), "no eleventh byte");
    assert!(a.admit(6));
    assert_eq!((a.items, a.bytes, a.most_items, a.most_bytes), (2, 10, 2, 10));
}

#[test]
fn budgets_are_set_aside_only_when_they_fit() {
    assert_eq!(set_aside(100, &[(2, 10), (3, 20)]), Some(80));
    assert_eq!(set_aside(79, &[(2, 10), (3, 20)]), None);
    assert_eq!(set_aside(u64::MAX, &[(u64::MAX, 2)]), None, "an overflowing product never fits");
    assert_eq!(set_aside(0, &[]), Some(0));
}
