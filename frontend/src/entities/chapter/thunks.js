import { createAsyncThunk } from "@reduxjs/toolkit";
import { chaptersApi } from "./api";

export const saveChapter = createAsyncThunk("chapter/save", (payload) =>
  chaptersApi.create(payload),
);
export const updateChapter = createAsyncThunk(
  "chapter/update",
  ({ id, ...payload }) => chaptersApi.update(id, payload),
);
export const deleteChapter = createAsyncThunk("chapter/delete", (id) =>
  chaptersApi.remove(id),
);
