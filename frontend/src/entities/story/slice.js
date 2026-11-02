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
  initialState: { items: [], status: "idle", error: null },
  reducers: {
    receiveStories(state, action) {
      state.items = action.payload;
      state.status = "succeeded";
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchStories.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(fetchStories.fulfilled, (state, action) => {
        state.status = "succeeded";
        state.items = action.payload;
      })
      .addCase(fetchStories.rejected, (state, action) => {
        state.status = "failed";
        state.error = action.error.message;
      })
      .addCase(updateStory.fulfilled, (state, action) => {
        const story = state.items.find((item) => item.id === action.payload.id);
        if (story) story.title = action.payload.title;
      });
  },
});

export const { receiveStories } = storiesSlice.actions;
export const storiesReducer = storiesSlice.reducer;
