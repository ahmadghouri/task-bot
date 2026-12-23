import mongoose from "mongoose";

export const { Schema } = mongoose;
export const { ObjectId, Mixed } = Schema.Types;

export const define = (name, collection, fields, indexes, options = {}) => {
  const schema = new Schema(fields, {
    collection,
    strict: "throw",
    versionKey: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    ...options,
  });
  for (const [keys, opts] of indexes) schema.index(keys, opts);
  return mongoose.model(name, schema);
};

export const lease = new Schema({ owner: { type: String, required: true }, until: { type: Date, required: true } }, { _id: false });
export const APPEND_ONLY = { timestamps: { createdAt: "created_at", updatedAt: false } };
export const project = { type: ObjectId, ref: "Project", required: true };
export const task = { type: ObjectId, ref: "Task", required: true };
