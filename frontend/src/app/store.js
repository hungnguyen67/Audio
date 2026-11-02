import { configureStore } from "@reduxjs/toolkit";
import { storiesReducer } from "../entities/story";

export const store = configureStore({ reducer: { stories: storiesReducer } });
