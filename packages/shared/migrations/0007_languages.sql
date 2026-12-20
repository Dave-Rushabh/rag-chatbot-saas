-- The chat in more languages than English. English is always on, so it is not in this list.
ALTER TABLE bots
  ADD COLUMN languages text[] NOT NULL DEFAULT '{}'
    CHECK (
      languages <@ ARRAY['ar', 'es', 'fr', 'de', 'it', 'pt', 'hi', 'ru']
      AND array_position(languages, NULL) IS NULL
      AND cardinality(languages) <= 8
    );

-- "question" and "answer" stay in English, so that the owner can read them and the bot can use
-- the owner's answer for every language. The visitor's own words are kept next to them.
ALTER TABLE replies
  ADD COLUMN language text NOT NULL DEFAULT 'en' CHECK (language ~ '^[a-z]{2}$'),
  ADD COLUMN original_question text CHECK (char_length(original_question) <= 500);
