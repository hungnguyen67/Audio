import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { storiesApi } from "./api";

export const fetchStories = createAsyncThunk(
  "stories/fetch",
  () => storiesApi.list(),
  {
    condition: (_, { getState }) => getState().stories.status !== "loading",
  },
);
export const createStory = createAsyncThunk("stories/create", (title) => storiesApi.create(title));
export const updateStory = createAsyncThunk("stories/updateStory", ({ id, title }) =>
  storiesApi.update(id, title),
);
export const deleteStory = createAsyncThunk("stories/deleteStory", (id) => storiesApi.remove(id));

const storiesSlice = createSlice({
  name: "stories",
  initialState: { items: [], status: "idle" },
  extraReducers: (builder) => {
    builder
      .addCase(fetchStories.pending, (state) => {
        state.status = "loading";
      })
      .addCase(fetchStories.fulfilled, (state, action) => {
        state.status = "succeeded";
        state.items = action.payload;
      })
      .addCase(fetchStories.rejected, (state) => {
        state.status = "failed";
      })
      .addCase(updateStory.fulfilled, (state, action) => {
        const story = state.items.find((item) => item.id === action.payload.id);
        if (story) story.title = action.payload.title;
      });
  },
});

export const storiesReducer = storiesSlice.reducer;
