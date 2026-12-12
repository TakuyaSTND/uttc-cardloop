CREATE TABLE IF NOT EXISTS accounts (
  id text PRIMARY KEY,
  email text UNIQUE NOT NULL,
  name text NOT NULL,
  password text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'operator')),
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0)
);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS firebase_uid text;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_firebase_uid ON accounts(firebase_uid) WHERE firebase_uid IS NOT NULL;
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
ALTER TABLE demo_accounts ADD COLUMN IF NOT EXISTS balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0);
ALTER TABLE demo_accounts ADD COLUMN IF NOT EXISTS photo_calls integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS demo_photo_usage (
  day date PRIMARY KEY,
  calls integer NOT NULL CHECK (calls >= 0)
);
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
ALTER TABLE listings ADD COLUMN IF NOT EXISTS card_reference text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS listing_card_reference ON listings(card_reference, condition) WHERE category='cards' AND card_reference<>'';
CREATE TABLE IF NOT EXISTS demo_market_sales (
  id text PRIMARY KEY,
  catalog_code text NOT NULL,
  price integer NOT NULL CHECK (price BETWEEN 1 AND 1000000),
  age_days integer NOT NULL CHECK (age_days BETWEEN 0 AND 365)
);
INSERT INTO demo_market_sales(id,catalog_code,price,age_days) VALUES
 ('aurora-1','aurora',6700,3),('aurora-2','aurora',7400,9),('aurora-3','aurora',7000,15),('aurora-4','aurora',6200,35),('aurora-5','aurora',8300,57),
 ('tidal-1','tidal',6600,5),('tidal-2','tidal',7100,12),('tidal-3','tidal',6800,28),
 ('atlas-1','atlas',2500,1),('atlas-2','atlas',2700,18),('atlas-3','atlas',3100,29)
 ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS listing_extra_images (
  listing_id text NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 2 AND 3),
  image text NOT NULL,
  PRIMARY KEY (listing_id, position)
);
CREATE TABLE IF NOT EXISTS listing_favorites (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  listing_id text NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, listing_id)
);
CREATE TABLE IF NOT EXISTS demo_listing_favorites (
  account_id text NOT NULL REFERENCES demo_accounts(id) ON DELETE CASCADE,
  listing_id text NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, listing_id)
);
CREATE TABLE IF NOT EXISTS orders (
  listing_id text PRIMARY KEY REFERENCES listings(id),
  buyer_id text NOT NULL REFERENCES accounts(id),
  credit integer NOT NULL CHECK (credit >= 0),
  payment integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'balance' CONSTRAINT orders_method_amount_check CHECK (
  (method = 'balance' AND payment BETWEEN 0 AND 10000)
  OR (method = 'card' AND credit = 0 AND payment BETWEEN 1 AND 1000000)
);
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_check;
CREATE TABLE IF NOT EXISTS demo_orders (
  buyer_id text NOT NULL REFERENCES demo_accounts(id) ON DELETE CASCADE,
  listing_id text NOT NULL,
  title text NOT NULL,
  method text NOT NULL,
  credit integer NOT NULL CHECK (credit >= 0),
  payment integer NOT NULL CHECK (
    (method = 'balance' AND payment BETWEEN 0 AND 10000)
    OR (method = 'card' AND credit = 0 AND payment BETWEEN 1 AND 1000000)
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (buyer_id, listing_id)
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
ALTER TABLE estimates ADD COLUMN IF NOT EXISTS source_listing text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS demo_estimates (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES demo_accounts(id) ON DELETE CASCADE,
  catalog_code text NOT NULL,
  amount integer NOT NULL CHECK (amount >= 0),
  result jsonb NOT NULL,
  source_listing text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved','review','requested','shipped','received','offered','completed','cancelled','returned')),
  final_amount integer CHECK (final_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS demo_estimates_owner ON demo_estimates(account_id);
CREATE TABLE IF NOT EXISTS demo_listings (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES demo_accounts(id) ON DELETE CASCADE,
  title text NOT NULL,
  condition text NOT NULL,
  description text NOT NULL,
  price integer NOT NULL CHECK (price BETWEEN 1 AND 1000000),
  category text NOT NULL CHECK (category IN ('', 'cards', 'accessories', 'other')),
  images jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS demo_listings_account ON demo_listings(account_id, created_at DESC);
CREATE TABLE IF NOT EXISTS demo_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id text NOT NULL REFERENCES demo_accounts(id) ON DELETE CASCADE,
  listing_id text NOT NULL,
  mine boolean NOT NULL,
  peer text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS demo_messages_account ON demo_messages(account_id, listing_id, id);
CREATE TABLE IF NOT EXISTS authenticity_reviews (
  buyer_id text NOT NULL REFERENCES accounts(id),
  listing_id text NOT NULL REFERENCES listings(id),
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  UNIQUE (buyer_id, listing_id)
);
CREATE TABLE IF NOT EXISTS demo_authenticity_reviews (
  buyer_id text NOT NULL REFERENCES demo_accounts(id) ON DELETE CASCADE,
  listing_id text NOT NULL REFERENCES listings(id),
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  UNIQUE (buyer_id, listing_id)
);
ALTER TABLE estimates ADD COLUMN IF NOT EXISTS evidence_history jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE demo_estimates ADD COLUMN IF NOT EXISTS evidence_history jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE estimates ADD COLUMN IF NOT EXISTS current_revision text NOT NULL DEFAULT '';
ALTER TABLE demo_estimates ADD COLUMN IF NOT EXISTS current_revision text NOT NULL DEFAULT '';
ALTER TABLE trades ADD COLUMN IF NOT EXISTS inspection_note text NOT NULL DEFAULT '';
ALTER TABLE demo_estimates ADD COLUMN IF NOT EXISTS inspection_note text NOT NULL DEFAULT '';
ALTER TABLE trades ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE demo_estimates ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE demo_estimates ADD COLUMN IF NOT EXISTS return_phase text NOT NULL DEFAULT ''
 CHECK (return_phase IN ('', 'requested', 'shipped', 'completed'));
ALTER TABLE estimates ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz;
ALTER TABLE demo_estimates ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz;
ALTER TABLE estimates ADD COLUMN IF NOT EXISTS pending_photo boolean NOT NULL DEFAULT false;
ALTER TABLE demo_estimates ADD COLUMN IF NOT EXISTS pending_photo boolean NOT NULL DEFAULT false;
