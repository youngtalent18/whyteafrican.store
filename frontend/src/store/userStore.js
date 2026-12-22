import { create } from "zustand";
import { toast } from "react-hot-toast";
import api from "../api/axios.js";
import cartStore from "./cartStore.js"; // 🔥 IMPORTANT

export const userStore = create((set) => ({
  user: null,
  loading: false,
  checkingAuth: true,

  setUser: (user) => set({ user }),

  // ================= REGISTER =================
  register: async ({ name, email, password, confirmPassword, referralCode }) => {
    set({ loading: true });

    if (password !== confirmPassword) {
      set({ loading: false });
      return toast.error("Passwords do not match");
    }

    try {
      const res = await api.post("/auth/register", {
        name,
        email,
        password,
        referralCode: referralCode?.trim() || undefined,
      });

      set({ loading: false });

      toast.success(res.data.message || "Check your email to verify account");

      return res.data;
    } catch (error) {
      set({ loading: false });

      toast.error(
        error.response?.data?.message ||
        error.message ||
        "Registration failed"
      );

      console.log("Register error:", error);
    }
  },

  // ================= LOGIN =================
  signIn: async ({ email, password }) => {
    set({ loading: true });

    try {
      const res = await api.post("/auth/login", {
        email,
        password,
      });

      // Set the signed-in user before loading their account-scoped cart.
      set({
        user: res.data.user,
        loading: false,
      });

      await cartStore.getState().getCartItems(res.data.user._id);

      toast.success("Login successful", {
        duration: 3000,
        id: "login-success",
      });

      return res.data;
    } catch (error) {
      set({ loading: false });

      toast.error(
        error.response?.data?.message || "Login failed",
        {
          duration: 3000,
          id: "login-failed",
        }
      );

      console.log("Login error:", error);

      throw error;
    }
  },

  // ================= LOGOUT =================
  logout: async () => {
    try {
      await api.post("/auth/logout");

      // 🔥 STEP 1: CLEAR USER
      set({ user: null });

      // Keep this account's local cart so it can be restored on the next login.
      cartStore.getState().removeCoupon();

      toast.success("Logged out", {
        duration: 3000,
        id: "logout-success",
      });
    } catch (error) {
      console.log("Logout error:", error);

      toast.error(
        error.response?.data?.message || "Logout failed",
        {
          duration: 3000,
          id: "logout-failed",
        }
      );
    }
  },

  // ================= CHECK AUTH =================
  checkAuth: async () => {
    set({ checkingAuth: true });

    try {
      const res = await api.get("/auth/profile");

      set({
        user: res.data,
        checkingAuth: false,
      });

      // 🔥 IMPORTANT: load cart AFTER restoring session
      await cartStore.getState().getCartItems(res.data._id);
    } catch (error) {
      set({
        user: null,
        checkingAuth: false,
      });

      console.log("Auth check failed:", error);
    }
  },
}));

export default userStore;
