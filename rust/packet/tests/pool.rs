use packet::pool::Pool;

#[test]
fn a_buffer_comes_back_only_when_the_last_lease_is_gone() {
    let pool = Pool::new(2, 64, 2);
    let mut a = pool.take().unwrap();
    assert!(a.buffer().push(1, 10, 3, b"abc"));
    assert!(a.buffer().push(2, 11, 3, b"def"));
    assert!(!a.buffer().push(3, 12, 1, b"g"), "two frames at most");
    let a = a.share();
    let b = pool.take().unwrap();
    assert!(pool.take().is_none(), "both buffers are held");
    let (a2, a3) = (a.clone(), a.clone());
    drop(a);
    drop(a2);
    assert!(pool.take().is_none(), "one lease still reads it");
    assert_eq!(
        a3.packets().map(|(f, d)| (f.number, d.to_vec())).collect::<Vec<_>>(),
        vec![(1, b"abc".to_vec()), (2, b"def".to_vec())]
    );
    assert_eq!((a3.len(), a3.bytes(), pool.used()), (2, 6, 2));
    drop(a3);
    let mut again = pool.take().expect("free once more");
    assert!(again.buffer().is_empty(), "and empty");
    drop(b);
    assert_eq!(pool.used(), 1);
}

#[test]
fn bytes_are_bounded_too() {
    let pool = Pool::new(1, 8, 16);
    let mut f = pool.take().unwrap();
    assert!(f.buffer().fits(8));
    assert!(!f.buffer().fits(9));
    assert!(f.buffer().push(1, 0, 5, b"12345"));
    assert!(!f.buffer().push(2, 0, 5, b"12345"));
}
