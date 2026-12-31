/// The numbers of the sounds of English in the model. It also knows other languages, which its voice never learned.
pub const SOUNDS: &[(&str, i32)] = &[
    ("aa", 21), ("ae", 22), ("ah", 23), ("ao", 27), ("aw", 28), ("ay", 29), ("b", 30), ("ch", 33), ("d", 34),
    ("dh", 35), ("eh", 39), ("er", 43), ("ey", 44), ("f", 45), ("g", 46), ("hh", 49), ("ih", 59), ("iy", 65),
    ("jh", 67), ("k", 68), ("l", 70), ("m", 71), ("n", 73), ("ng", 74), ("ow", 80), ("oy", 81), ("p", 82), ("r", 85),
    ("s", 87), ("sh", 88), ("t", 89), ("th", 90), ("uh", 99), ("uw", 103), ("V", 14), ("w", 108), ("y", 110),
    ("z", 111), ("zh", 112),
];
pub const MARKS: &[(char, i32)] = &[('!', 208), ('?', 209), ('\u{2026}', 210), (',', 211), ('.', 212), ('\'', 213), ('-', 214)];
pub const EDGE: i32 = 0;
pub const UNKNOWN: i32 = 218;
