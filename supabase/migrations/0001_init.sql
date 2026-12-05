-- Bible Scholar Bot: verse metadata and cross-reference graph.
-- Only public-domain text (WEB) is stored. ESV/NIV are never persisted here.

create table verses_metadata (
  id        integer primary key,            -- dense index in canonical order (OT, Apocrypha, NT); matches graph assets
  osis      text    not null unique,        -- e.g. 'Gen.1.1', 'Sir.24.3'
  book      text    not null,               -- OSIS book id
  chapter   smallint not null check (chapter > 0),
  verse     smallint not null check (verse > 0),
  section   text    not null check (section in ('OT', 'AP', 'NT')),
  web_text  text    not null                -- World English Bible (public domain)
);

create table cross_references (
  source_id integer  not null references verses_metadata(id),
  target_id integer  not null references verses_metadata(id),
  weight    smallint not null,              -- OpenBible votes, or round(similarity*100) for semantic links
  rel_type  text     not null check (rel_type in ('direct_quote', 'thematic', 'typological', 'semantic', 'unclassified')),
  primary key (source_id, target_id, rel_type)
);

create index cross_references_source_weight on cross_references (source_id, weight desc);
create index cross_references_target_weight on cross_references (target_id, weight desc);

-- Locked down: no policies, so only the server (service role) can read or write.
alter table verses_metadata  enable row level security;
alter table cross_references enable row level security;
