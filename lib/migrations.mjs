// Database schema, applied in order. Each migration is a list of single SQL statements
// (the Neon HTTP driver runs one statement per query). Never edit a released migration; add a new one.
export const migrations = [
  {
    version: 1,
    name: 'core: brands, admin, sessions, accounts, post queue',
    statements: [
      `CREATE TABLE brands (
        id text PRIMARY KEY,
        name text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      )`,
      `INSERT INTO brands (id, name) VALUES
        ('iowa-music-awards', 'Iowa Music Awards'),
        ('t1-entertainment', 'T1 Entertainment'),
        ('tone-da-boss', 'Tone Da Boss'),
        ('dj-tone-da-boss', 'DJ Tone Da Boss'),
        ('iowa-summer-jam', 'Iowa Summer Jam'),
        ('big-bang', 'Big Bang')
        ON CONFLICT DO NOTHING`,
      `CREATE TABLE admins (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        username text NOT NULL UNIQUE,
        password_hash text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE sessions (
        token_hash text PRIMARY KEY,
        admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        user_agent text
      )`,
      `CREATE TABLE login_attempts (
        id bigserial PRIMARY KEY,
        ip text NOT NULL,
        ok boolean NOT NULL,
        at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX login_attempts_ip_at ON login_attempts (ip, at)`,
      `CREATE TABLE social_accounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        platform text NOT NULL CHECK (platform IN ('facebook', 'instagram')),
        external_id text NOT NULL,
        name text NOT NULL,
        username text,
        facebook_page_id text,
        brand_id text REFERENCES brands(id),
        token_enc text NOT NULL,
        connected_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (platform, external_id)
      )`,
      `CREATE UNIQUE INDEX social_accounts_one_per_brand ON social_accounts (brand_id, platform) WHERE brand_id IS NOT NULL`,
      `CREATE TABLE posts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id text NOT NULL REFERENCES brands(id),
        platform text NOT NULL CHECK (platform IN ('facebook', 'instagram')),
        caption text NOT NULL DEFAULT '',
        media_url text NOT NULL DEFAULT '',
        media_type text CHECK (media_type IN ('image', 'video')),
        contains_family boolean NOT NULL DEFAULT false,
        scheduled_at timestamptz NOT NULL,
        status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'publishing', 'processing', 'published', 'failed', 'needs_check', 'canceled')),
        source jsonb NOT NULL DEFAULT '{}'::jsonb,
        dedupe_key text NOT NULL UNIQUE,
        approved_at timestamptz,
        attempts integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz,
        locked_at timestamptz,
        container_id text,
        external_id text,
        published_at timestamptz,
        last_error text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX posts_due ON posts (status, scheduled_at)`,
      `CREATE INDEX posts_brand_time ON posts (brand_id, scheduled_at)`,
      `CREATE TABLE publish_attempts (
        id bigserial PRIMARY KEY,
        post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        step text NOT NULL,
        ok boolean NOT NULL,
        external_id text,
        error text,
        at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX publish_attempts_post ON publish_attempts (post_id, at)`
    ]
  },
  {
    version: 2,
    name: 'music campaigns (reviewed version of ChatGPT proposal in docs/MUSIC_CAMPAIGNS.md)',
    statements: [
      `CREATE TABLE artists (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        instagram text,
        tiktok text,
        contact_private text,
        created_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE albums (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id text NOT NULL REFERENCES brands(id),
        title text NOT NULL,
        target_release_date date,
        status text NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'in_progress', 'released', 'archived')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE songs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id text NOT NULL REFERENCES brands(id),
        album_id uuid REFERENCES albums(id) ON DELETE SET NULL,
        title text NOT NULL,
        release_date date,
        release_status text NOT NULL DEFAULT 'unreleased' CHECK (release_status IN ('unreleased', 'scheduled', 'released')),
        catalog_status text NOT NULL DEFAULT 'active' CHECK (catalog_status IN ('active', 'rotation', 'retired')),
        single_order smallint CHECK (single_order BETWEEN 1 AND 20),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE UNIQUE INDEX songs_album_single_order ON songs (album_id, single_order) WHERE album_id IS NOT NULL AND single_order IS NOT NULL`,
      `CREATE TABLE song_verses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        song_id uuid NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
        ordinal smallint NOT NULL CHECK (ordinal >= 1),
        performer text,
        lyric_text_private text,
        UNIQUE (song_id, ordinal)
      )`,
      `CREATE TABLE song_features (
        song_id uuid NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
        artist_id uuid NOT NULL REFERENCES artists(id),
        role text NOT NULL DEFAULT 'feature',
        PRIMARY KEY (song_id, artist_id, role)
      )`,
      `CREATE TABLE media_assets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        brand_id text NOT NULL REFERENCES brands(id),
        title text NOT NULL,
        private_storage_key text,
        media_type text NOT NULL CHECK (media_type IN ('image', 'video', 'audio', 'document')),
        duration_ms integer,
        rights_status text NOT NULL DEFAULT 'unknown' CHECK (rights_status IN ('unknown', 'owned', 'licensed', 'permission_needed', 'not_allowed')),
        privacy_class text NOT NULL DEFAULT 'public' CHECK (privacy_class IN ('public', 'unreleased', 'family', 'private')),
        platform_allowlist text[] NOT NULL DEFAULT '{}',
        last_used_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE campaign_templates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        version integer NOT NULL DEFAULT 1,
        scope text NOT NULL CHECK (scope IN ('song', 'album')),
        UNIQUE (name, version)
      )`,
      `CREATE TABLE template_tasks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        template_id uuid NOT NULL REFERENCES campaign_templates(id) ON DELETE CASCADE,
        task_key text NOT NULL,
        label text NOT NULL,
        sort_order integer NOT NULL DEFAULT 0,
        repeat_kind text NOT NULL DEFAULT 'none' CHECK (repeat_kind IN ('none', 'verse', 'weekly', 'count')),
        required_count smallint NOT NULL DEFAULT 1 CHECK (required_count >= 1),
        required boolean NOT NULL DEFAULT true,
        UNIQUE (template_id, task_key)
      )`,
      `CREATE TABLE campaigns (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        song_id uuid REFERENCES songs(id) ON DELETE CASCADE,
        album_id uuid REFERENCES albums(id) ON DELETE CASCADE,
        template_id uuid NOT NULL REFERENCES campaign_templates(id),
        template_version integer NOT NULL,
        start_date date,
        target_date date,
        status text NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'active', 'done', 'canceled')),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((song_id IS NULL) <> (album_id IS NULL))
      )`,
      `CREATE TABLE campaign_tasks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        template_task_id uuid NOT NULL REFERENCES template_tasks(id),
        occurrence_key text NOT NULL DEFAULT '1',
        due_at timestamptz,
        status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'review', 'done', 'skipped')),
        skip_approved boolean NOT NULL DEFAULT false,
        completed_at timestamptz,
        notes text,
        UNIQUE (campaign_id, template_task_id, occurrence_key)
      )`,
      `CREATE TABLE task_assets (
        task_id uuid NOT NULL REFERENCES campaign_tasks(id) ON DELETE CASCADE,
        asset_id uuid NOT NULL REFERENCES media_assets(id),
        role text NOT NULL DEFAULT 'deliverable',
        PRIMARY KEY (task_id, asset_id, role)
      )`,
      `CREATE TABLE campaign_post_links (
        task_id uuid NOT NULL REFERENCES campaign_tasks(id) ON DELETE CASCADE,
        post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        PRIMARY KEY (task_id, post_id)
      )`,
      `ALTER TABLE posts ADD COLUMN media_asset_id uuid REFERENCES media_assets(id)`
    ]
  },
  {
    version: 3,
    name: 'one account can post for several brands; Big Bang Foundation name',
    statements: [
      `CREATE TABLE brand_accounts (
        brand_id text NOT NULL REFERENCES brands(id),
        platform text NOT NULL CHECK (platform IN ('facebook', 'instagram')),
        account_id uuid NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
        PRIMARY KEY (brand_id, platform)
      )`,
      `CREATE INDEX brand_accounts_account ON brand_accounts (account_id)`,
      `INSERT INTO brand_accounts (brand_id, platform, account_id) SELECT brand_id, platform, id FROM social_accounts WHERE brand_id IS NOT NULL ON CONFLICT DO NOTHING`,
      `DROP INDEX IF EXISTS social_accounts_one_per_brand`,
      `UPDATE social_accounts SET brand_id = NULL`,
      `UPDATE brands SET name = 'Big Bang Foundation' WHERE id = 'big-bang'`
    ]
  },
  {
    version: 4,
    name: 'carousel posts (2 to 10 pictures in one post)',
    statements: [
      `ALTER TABLE posts ADD COLUMN media_urls jsonb NOT NULL DEFAULT '[]'::jsonb`,
      `ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_media_type_check`,
      `ALTER TABLE posts ADD CONSTRAINT posts_media_type_check CHECK (media_type IN ('image', 'video', 'carousel'))`
    ]
  },
  {
    version: 5,
    name: 'ideas board: ideas sorted into lists, with brand, platforms and a date',
    statements: [
      `CREATE TABLE ideas (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        notes text NOT NULL DEFAULT '',
        list_name text NOT NULL DEFAULT '',
        brand_id text REFERENCES brands(id),
        kind text NOT NULL DEFAULT 'post' CHECK (kind IN ('post', 'task')),
        platforms text[] NOT NULL DEFAULT '{}' CHECK (platforms <@ ARRAY['facebook', 'instagram', 'tiktok', 'youtube', 'x', 'threads']::text[]),
        due_date date,
        due_time time,
        same_day_as uuid REFERENCES ideas(id) ON DELETE SET NULL,
        caption text NOT NULL DEFAULT '',
        tags text NOT NULL DEFAULT '',
        media_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
        status text NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'queued', 'done', 'dropped')),
        sort_order integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (same_day_as IS NULL OR same_day_as <> id)
      )`,
      `CREATE INDEX ideas_list ON ideas (list_name, sort_order, created_at)`
    ]
  },
  {
    version: 6,
    name: 'owner ideas from 2026-12-14 (Alphanumeric Flow, POP STAR rollout, Victory Lap)',
    statements: [
      `INSERT INTO ideas (id, title, notes, list_name, brand_id, kind, platforms, due_date, due_time, same_day_as, tags, sort_order) VALUES
        ('a1f00000-0000-4000-8000-000000000001', 'Alphanumeric Flow — full video',
         'Post the full video today on all platforms. Tone Da Boss x DStreetMC. Recorded at Sound Box Recording Studio, mixed and mastered by J. Limm.',
         'Alphanumeric Flow', 'tone-da-boss', 'post', ARRAY['facebook','instagram','tiktok','youtube','x','threads'], DATE '2026-12-14', TIME '18:00', NULL, '@dstreetmc', 1),
        ('a1f00000-0000-4000-8000-000000000002', 'POP STAR — upload the song and set the release date',
         'Upload POP STAR for distribution and pick the release date. The rest of this list hangs off that date.',
         'POP STAR rollout', 'tone-da-boss', 'task', '{}', NULL, NULL, NULL, '', 1),
        ('a1f00000-0000-4000-8000-000000000003', 'POP STAR teaser — photos of Tone and Azonte',
         'Teaser before the release: just photos of me and Azonte.',
         'POP STAR rollout', 'tone-da-boss', 'post', ARRAY['facebook','instagram','tiktok','youtube','x','threads'], NULL, NULL, NULL, 'Azonte (add his handle)', 2),
        ('a1f00000-0000-4000-8000-000000000004', 'POP STAR — video snippet + artwork with the release date',
         'A snippet of the video and the artwork with the release date on it.',
         'POP STAR rollout', 'tone-da-boss', 'post', ARRAY['facebook','instagram','tiktok','youtube','x','threads'], NULL, NULL, NULL, 'Azonte (add his handle)', 3),
        ('a1f00000-0000-4000-8000-000000000005', 'Story Time clip with Azonte',
         'A clip from my Story Time with Azonte. Fits Story Time Sunday.',
         'POP STAR rollout', 'tone-da-boss', 'post', ARRAY['facebook','instagram','tiktok','youtube','x','threads'], NULL, NULL, NULL, 'Azonte (add his handle)', 4),
        ('a1f00000-0000-4000-8000-000000000007', 'Victory Lap — new lyric video release',
         'Release the new lyric video. Tag Stevie Stone for the remix.',
         'Victory Lap', 'tone-da-boss', 'post', ARRAY['facebook','instagram','tiktok','youtube','x','threads'], NULL, NULL, NULL, 'Stevie Stone (add his handle)', 1),
        ('a1f00000-0000-4000-8000-000000000006', 'Kansas City throwback (Victory Lap)',
         'Throwback of us going to Kansas City: pictures and video, narrated, explaining it, with the Victory Lap instrumental underneath. End by showing the official video, the Kansas City Chiefs video, and the song on all streaming platforms. Same day as the new lyric video.',
         'Victory Lap', 'tone-da-boss', 'post', ARRAY['facebook','instagram','tiktok','youtube','x','threads'], NULL, NULL, 'a1f00000-0000-4000-8000-000000000007', '', 2)
        ON CONFLICT (id) DO NOTHING`
    ]
  },
  {
    version: 7,
    name: 'people on a post: Instagram collaborators and tags, Facebook Page mentions',
    statements: [
      `ALTER TABLE posts ADD COLUMN people jsonb NOT NULL DEFAULT '[]'::jsonb`
    ]
  },
  {
    version: 8,
    name: 'owner-managed assistant connector keys',
    statements: [
      `CREATE TABLE assistant_keys (
        name text PRIMARY KEY CHECK (name IN ('Claude','ChatGPT','Muse')),
        key_hash text UNIQUE NOT NULL,
        owner_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz
      )`
    ]
  }
];
