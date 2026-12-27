-- One row per sign-in attempt. The message a wallet signs is rebuilt from
-- this row, so the server never trusts message text from the browser.
CREATE TABLE auth_nonces (
  nonce TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  issued_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT
);

CREATE INDEX auth_nonces_expires ON auth_nonces (expires_at);
