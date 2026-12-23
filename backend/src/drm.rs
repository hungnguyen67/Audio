//! Sec-MS-GEC token for the Edge TTS websocket endpoint.
//!
//! The service now issues version 2 tokens: `<16 hex>-<64 hex>` built from an
//! obfuscated SHA-256 digest and a CS64 digest of `"<ticks><trusted client token>"`.
//! This is a faithful port of `edge_tts.drm` (verified against the Python package
//! in the unit tests below); a plain SHA-256 token is rejected with HTTP 403.

use crate::config::TRUSTED_CLIENT_TOKEN;

const WIN_EPOCH: f64 = 11_644_473_600.0;
const S_TO_NS: f64 = 1e9;

const SHA256_INITIAL: [u32; 8] = [
    0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
];

const SHA256_STATE: [u32; 8] = [
    0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
];

const SHA256_SCHEDULE: [u32; 14] = [
    0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
    0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564,
];

const SHA256_ROUND_CONSTANTS: [u32; 64] = [
    0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
    0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
    0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
    0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
    0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
    0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
    0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
    0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];

const SHA256_ADJUSTMENT: u32 = 0xC9DC06A7;
const SHA256_SIGMA0_ADJUSTMENT: u32 = 0x059C0B80;
const SHA256_SIGMA1_ADJUSTMENT: u32 = 0x000B92C0;

const CS64_COEFFICIENTS: [(u32, u32); 14] = [
    (0xE82E91B1, 0xB32700D0),
    (0x44DE24C6, 0x88DFF51D),
    (0x3BEB65BC, 0x29514038),
    (0xC89C5933, 0xB328CBDF),
    (0x8D1EC211, 0xD405B4D5),
    (0x314EF5D5, 0x26E55F3C),
    (0xE92491B1, 0x607801C6),
    (0xF0A5B9D5, 0x82B2C1FB),
    (0x06064CF3, 0xFA51A3DA),
    (0xDA79FA60, 0x207CC464),
    (0xBED20560, 0x3C3C74F3),
    (0x89F9C9F8, 0xD2D14B61),
    (0x35FA38C6, 0xBB04A2C1),
    (0xCB49E3C6, 0xC5626167),
];
const CS64_FACTOR: u32 = 0x82893933;
const CS64_ADJUSTMENT0: u32 = 0xF2F90B1A;
const CS64_ADJUSTMENT1: u32 = 0x0B1A0000;

fn sigma0(value: u32) -> u32 {
    (value >> 7) ^ (value << 25) ^ (value >> 18) ^ (value << 14) ^ (value >> 3)
}

fn sigma1(value: u32) -> u32 {
    (value >> 17) ^ (value << 15) ^ (value >> 19) ^ (value << 13) ^ (value >> 10)
}

fn round_constant(first_round: usize, index: usize) -> u32 {
    if first_round == 14 && index == 14 {
        return SHA256_ADJUSTMENT;
    }
    SHA256_ROUND_CONSTANTS[index]
}

fn rounds(state: &[u32; 8], words: &[u32], first_round: usize) -> [u32; 8] {
    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] =
        state.map(|value| value as u64);
    for index in first_round..64 {
        let rotated_e = e.wrapping_mul(0x1_0000_0001);
        let rotated_a = a.wrapping_mul(0x1_0000_0001);
        let t1 = h
            .wrapping_add((rotated_e >> 6) ^ (rotated_e >> 11) ^ (rotated_e >> 25))
            .wrapping_add(g ^ (e & (f ^ g)))
            .wrapping_add(round_constant(first_round, index) as u64)
            .wrapping_add(words[index] as u64);
        let t2 = ((rotated_a >> 2) ^ (rotated_a >> 13) ^ (rotated_a >> 22))
            .wrapping_add((a & b) | (c & (a | b)));
        let next_a = t1.wrapping_add(t2) & u32::MAX as u64;
        let next_e = d.wrapping_add(t1) & u32::MAX as u64;
        h = g;
        g = f;
        f = e;
        e = next_e;
        d = c;
        c = b;
        b = a;
        a = next_a;
    }
    [a, b, c, d, e, f, g, h].map(|value| value as u32)
}

fn expand_schedule(words: &mut Vec<u32>, first_word: usize) {
    for index in first_word..64 {
        let previous_two = words[index - 2];
        let previous_fifteen = words[index - 15];
        let value = sigma1(previous_two)
            .wrapping_add(words[index - 7])
            .wrapping_add(sigma0(previous_fifteen))
            .wrapping_add(words[index - 16]);
        words.push(value & u32::MAX);
    }
}

fn initial_state(prefix: &[u8]) -> [u32; 8] {
    let mut words = vec![0u32; 14];
    words.push(((prefix[0] as u32) << 16) | ((prefix[1] as u32) << 8) | prefix[2] as u32);
    words.push(u32::from_be_bytes([prefix[3], prefix[4], prefix[5], prefix[6]]));
    for index in 16..30 {
        let mut value = SHA256_SCHEDULE[index - 16];
        if index - 2 >= 14 {
            let adjustment = if index == 16 { sigma1(words[index - 2]) ^ SHA256_SIGMA1_ADJUSTMENT } else { sigma1(words[index - 2]) };
            value = value.wrapping_add(adjustment);
        }
        if index - 7 >= 14 {
            value = value.wrapping_add(words[index - 7]);
        }
        if index - 15 >= 14 {
            let adjustment = if index == 29 { sigma0(words[index - 15]) ^ SHA256_SIGMA0_ADJUSTMENT } else { sigma0(words[index - 15]) };
            value = value.wrapping_add(adjustment);
        }
        words.push(value & u32::MAX);
    }
    words.push(
        sigma1(words[28])
            .wrapping_add(words[23])
            .wrapping_add(sigma0(words[15]))
            .wrapping_add(words[14])
            .wrapping_add(SHA256_ADJUSTMENT)
            .wrapping_sub(SHA256_ROUND_CONSTANTS[14]),
    );
    expand_schedule(&mut words, 31);
    let working = rounds(&SHA256_STATE, &words, 14);
    std::array::from_fn(|index| SHA256_INITIAL[index].wrapping_add(working[index]))
}

fn digest(data: &[u8]) -> [u8; 32] {
    let length = 57 + data.len();
    let mut padded = data[7..].to_vec();
    padded.push(0x80);
    let zeros = ((55i64 - length as i64).rem_euclid(64)) as usize;
    padded.extend(std::iter::repeat(0u8).take(zeros));
    padded.extend_from_slice(&((length as u64) * 8).to_be_bytes());

    let mut state = initial_state(&data[..7]);
    for block in padded.chunks(64) {
        let mut words: Vec<u32> = block
            .chunks(4)
            .map(|word| u32::from_be_bytes([word[0], word[1], word[2], word[3]]))
            .collect();
        expand_schedule(&mut words, 16);
        let working = rounds(&state, &words, 0);
        state = std::array::from_fn(|index| state[index].wrapping_add(working[index]));
    }

    let mut output = [0u8; 32];
    for (index, word) in state.iter().enumerate() {
        output[index * 4..index * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    output
}

fn little_endian_words(mut data: Vec<u8>) -> Vec<u32> {
    while data.len() % 4 != 0 {
        data.push(0);
    }
    let mut words: Vec<u32> = data
        .chunks(4)
        .map(|word| u32::from_le_bytes([word[0], word[1], word[2], word[3]]))
        .collect();
    if words.len() % 2 == 1 {
        words.push(0);
    }
    words
}

fn cs64(data: &[u8], digest: &[u8; 32]) -> [u32; 2] {
    let key_a = u32::from_le_bytes([digest[0], digest[1], digest[2], digest[3]]) | 1;
    let key_b = u32::from_le_bytes([digest[4], digest[5], digest[6], digest[7]]) | 1;
    let factors = [key_a.wrapping_mul(CS64_FACTOR), key_b.wrapping_mul(CS64_FACTOR)];

    let mut terms: Vec<u32> = CS64_COEFFICIENTS
        .iter()
        .enumerate()
        .map(|(index, (coefficient, _))| coefficient.wrapping_mul(factors[index % 2]))
        .collect();
    let mut offsets: Vec<u32> = CS64_COEFFICIENTS.iter().map(|(_, offset)| *offset).collect();

    let mut payload = vec![0u8];
    payload.extend_from_slice(data);
    for (index, word) in little_endian_words(payload).into_iter().enumerate() {
        let mut term = word.wrapping_mul(if index % 2 == 0 { key_a } else { key_b });
        let mut offset = word
            .rotate_left(16)
            .wrapping_mul(if index % 2 == 0 { 0xEF0569FB } else { 0xC31713DB });
        if index == 0 {
            term = term.wrapping_add(CS64_ADJUSTMENT0.wrapping_mul(factors[0]));
            offset = offset.wrapping_add(CS64_ADJUSTMENT1);
        }
        terms.push(term);
        offsets.push(offset);
    }

    let mut swap_accumulator = 0u32;
    let mut swap_last = 0u32;
    let mut state = 0u32;
    let mut accumulator = 0u32;
    let mut index = 0;
    while index < terms.len() {
        let first = terms[index];
        let second = terms[index + 1];
        let mixed = offsets[index].wrapping_add(first).rotate_left(16);
        let product = mixed.wrapping_mul(0x76F50F34);
        swap_accumulator = swap_accumulator.wrapping_add(
            product.rotate_left(16).wrapping_mul(0xC3EFEA97).wrapping_add(product),
        );
        let mixed = offsets[index + 1].wrapping_add(second).rotate_left(16);
        let product = mixed.wrapping_mul(0x1881CE3C);
        swap_last = product.rotate_left(16).wrapping_mul(0x35BD1EC9).wrapping_add(product);
        swap_accumulator = swap_accumulator.wrapping_add(swap_last);

        state = state.wrapping_mul(key_a).wrapping_add(first);
        state = state.rotate_left(16).wrapping_mul(0xCF98B111);
        state = state.rotate_left(16).wrapping_mul(0x87085B9F);
        state = state.rotate_left(16).wrapping_mul(0x12CEB96D);
        state = state.rotate_left(16).wrapping_mul(0x257E1D83);
        accumulator = accumulator.wrapping_add(state);

        state = state.wrapping_mul(key_b).wrapping_add(second);
        state = state.rotate_left(16).wrapping_mul(0xA27416F5);
        state = state.rotate_left(16).wrapping_mul(0xD38396FF);
        state = state.rotate_left(16).wrapping_mul(0x7C932B89);
        state = state.rotate_left(16).wrapping_mul(0xBFA49F69);
        accumulator = accumulator.wrapping_add(state);

        index += 2;
    }
    [swap_last ^ state, swap_accumulator ^ accumulator]
}

fn token_hash(data: &[u8]) -> String {
    let digest = digest(data);
    let cs64 = cs64(data, &digest);
    format!(
        "{:08X}{:08X}-{}",
        cs64[0].swap_bytes(),
        cs64[1].swap_bytes(),
        digest.iter().map(|byte| format!("{byte:02X}")).collect::<String>()
    )
}

pub fn generate(timestamp: f64) -> String {
    let mut ticks = timestamp + WIN_EPOCH;
    ticks -= ticks % 300.0;
    ticks *= S_TO_NS / 100.0;
    token_hash(format!("{ticks:.0}{TRUSTED_CLIENT_TOKEN}").as_bytes())
}

#[cfg(test)]
mod tests {
    use super::generate;

    #[test]
    fn matches_edge_tts_version_two_tokens() {
        let cases = [
            (1_700_000_000.0, "2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2"),
            (1_766_400_000.0, "FD647B89CB4589B2-60103B750EC7109A7C9A581C817578D476C2367DB5B457E5F4F5FD9394F14507"),
            (1_234_567_890.5, "BA405D1577B8E0CE-61F01E88539977A1A1E969572D82EECFA45FB1E5DEBD122D6ACBAF0054F959E5"),
            (1_000_000_000.0, "5E9153719FADA922-14D2A75113EC5862E17303287DCDB197E3A671DF9FCC53C100D6B27928384B98"),
        ];
        for (timestamp, expected) in cases {
            assert_eq!(generate(timestamp), expected);
        }
    }
}
