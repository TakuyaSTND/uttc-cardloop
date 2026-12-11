CREATE TABLE IF NOT EXISTS accounts (
  id text PRIMARY KEY,
  email text UNIQUE NOT NULL,
  name text NOT NULL,
  password text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'operator')),
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0)
);
CREATE TABLE IF NOT EXISTS sessions (
  hash text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days')
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS demo_accounts (
  id text PRIMARY KEY,
  session_hash text UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '2 hours')
);
CREATE INDEX IF NOT EXISTS demo_accounts_expiry ON demo_accounts(expires_at);
CREATE TABLE IF NOT EXISTS listings (
  id text PRIMARY KEY,
  seller_id text NOT NULL REFERENCES accounts(id),
  title text NOT NULL,
  condition text NOT NULL,
  description text NOT NULL,
  price integer NOT NULL CHECK (price > 0),
  art text NOT NULL DEFAULT 'plain',
  image text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '' CHECK (category IN ('', 'cards', 'accessories', 'other'));
CREATE TABLE IF NOT EXISTS orders (
  listing_id text PRIMARY KEY REFERENCES listings(id),
  buyer_id text NOT NULL REFERENCES accounts(id),
  credit integer NOT NULL CHECK (credit >= 0),
  payment integer NOT NULL CHECK (payment BETWEEN 0 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS messages (
  id text PRIMARY KEY,
  listing_id text NOT NULL REFERENCES listings(id),
  buyer_id text NOT NULL REFERENCES accounts(id),
  sender_id text NOT NULL REFERENCES accounts(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_thread ON messages(listing_id, buyer_id, created_at);
CREATE TABLE IF NOT EXISTS estimates (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id),
  catalog_code text NOT NULL,
  image text,
  extra_image text,
  amount integer NOT NULL CHECK (amount >= 0),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS trades (
  id text PRIMARY KEY REFERENCES estimates(id),
  status text NOT NULL CHECK (status IN ('review', 'requested', 'shipped', 'received', 'offered', 'completed', 'cancelled', 'returned')),
  final_amount integer CHECK (final_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
