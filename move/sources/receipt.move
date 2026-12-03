/// Shared helpers for receipts stored on Walrus and encrypted with Seal.
module yetisplit::receipt;

use std::string::String;

const MAX_BLOB_ID_LEN: u64 = 128;
const MAX_TEXT_LEN: u64 = 256;

/// A Walrus blob ID is a short base64url string. We only check that it is
/// non-empty and bounded; the app verifies the blob itself on Walrus.
public fun is_valid_blob_id(blob_id: &String): bool {
    let len = blob_id.length();
    len > 0 && len <= MAX_BLOB_ID_LEN
}

/// `none` is always valid; `some` must hold a valid blob ID.
public fun is_valid_optional(blob_id: &Option<String>): bool {
    if (blob_id.is_some()) is_valid_blob_id(blob_id.borrow()) else true
}

/// Names, memos and descriptions are kept short to bound object size.
public fun is_valid_text(text: &String): bool {
    text.length() <= MAX_TEXT_LEN
}

/// Seal identities in YetiSplit are `object_id_bytes || nonce`, so each
/// encrypted receipt is bound to the room or budget it belongs to.
public fun has_prefix(id: &vector<u8>, prefix: &vector<u8>): bool {
    let n = prefix.length();
    if (id.length() < n) return false;
    let mut i = 0;
    while (i < n) {
        if (id[i] != prefix[i]) return false;
        i = i + 1;
    };
    true
}
