import mongoose from "mongoose";

export const connectDB = async() => {
    try {
        const uri = process.env.MONGODB_URI;
        if (!uri) {
            throw new Error("MONGODB_URI is required");
        }
        const conn = await mongoose.connect(uri, {
            serverSelectionTimeoutMS: 10000,
        });
        console.log(`MongoDB connected: ${conn.connection.host}`);
    }catch (error) {
        console.error(`MongoDB connection failed: ${error.message}`);
        throw error;
    }
}

export default connectDB;
