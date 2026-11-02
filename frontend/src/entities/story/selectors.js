export const selectStories = (state) => state.stories.items;
export const selectStoriesState = (state) => state.stories;
export const selectStoriesStatus = (state) => state.stories.status;
export const selectStoriesError = (state) => state.stories.error;
export const selectStoryById = (id) => (state) =>
  id ? state.stories.items.find((story) => story.id === id) : undefined;
