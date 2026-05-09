CREATE UNIQUE INDEX "game_session_entries_session_user_unique" ON "game_session_entries" USING btree ("session_id","user_id");
