import { create } from "zustand";
import { persist } from "zustand/middleware";
import { toast } from "react-hot-toast";
import api from "../api/axios.js";

const cartStore = create(
  persist(
    (set, get) => ({
      cart: [],
      coupon: null,
      subtotal: 0,
      total: 0,
      discount: 0,
      loading: false,
      orders: [],
      coupons: [],
      ownerId: null,

      // ================= ADMIN =================
      getAllCoupons: async () => {
        try {
          const res = await api.get("/coupon/admin");
          set({ coupons: res.data });
        } catch (error) {
          console.log("Failed to fetch coupons", error);
        }
      },

      toggleCoupon: async (id) => {
        try {
          await api.patch(`/coupon/admin/toggle/${id}`);
          get().getAllCoupons();
        } catch (error) {
          console.log("Toggle failed", error);
        }
      },

      deleteCoupon: async (id) => {
        try {
          await api.delete(`/coupon/admin/${id}`);
          get().getAllCoupons();
        } catch (error) {
          console.log("Delete failed", error);
        }
      },

      // ================= ORDERS =================
      getOrders: async () => {
        try {
          const res = await api.get("/payment/orders");
          set({ orders: res.data });
        } catch (error) {
          console.log("Failed to fetch orders", error);
        }
      },

      // ================= COUPON =================
      getCoupon: async () => {
        try {
          const res = await api.get("/coupon");
          set({ coupon: res.data });
          get().syncTotals();
        } catch (error) {
          set({ coupon: null });
          console.log("Failed to fetch coupon", error);
        }
      },

      applyCoupon: async (code) => {
        try {
          set({ loading: true });

          const res = await api.post("/coupon/validate", { code });

          if (!res.data?.discountPercentage) {
            throw new Error("Invalid coupon");
          }

          set({ coupon: res.data });
          get().syncTotals();

          toast.success("Coupon applied", { id: "coupon-applied" });
        } catch (error) {
          toast.error(error.response?.data?.message || "Invalid coupon", { id: "invalid-coupon" });
        } finally {
          set({ loading: false });
        }
      },

      redeemLoyaltyCoupon: async () => {
        try {
          set({ loading: true });

          const res = await api.post("/coupon/loyalty/redeem");

          set({ coupon: res.data.coupon });
          get().syncTotals();

          toast.success(res.data.message || "Loyalty discount redeemed", {
            id: "loyalty-redeemed",
          });

          return res.data;
        } catch (error) {
          toast.error(error.response?.data?.message || "Could not redeem points", {
            id: "loyalty-redeem-failed",
          });

          throw error;
        } finally {
          set({ loading: false });
        }
      },

      removeCoupon: () => {
        set({ coupon: null });
        get().syncTotals();
      },

      // ================= SAFE TOTAL ENGINE =================
      syncTotals: () => {
        const state = get();
        const cart = Array.isArray(state.cart) ? state.cart : [];

        const subtotal = cart.reduce(
          (sum, item) =>
            sum + (Number(item.price) || 0) * (Number(item.quantity) || 1),
          0
        );

        let discount = 0;
        let total = subtotal;

        if (state.coupon?.discountPercentage) {
          discount = (subtotal * state.coupon.discountPercentage) / 100;
          total = subtotal - discount;
        }

        set({ subtotal, total, discount });
      },

      normalizeCart: () => {
        set((state) => ({
          cart: (Array.isArray(state.cart) ? state.cart : []).map((item) => ({
            ...item,
            productId: item.productId?._id || item.productId,
            size: item.size ?? item.selectedSize ?? null,
            quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
            price: Number(item.price) || 0,
          })),
        }));
        get().syncTotals();
      },

      // ================= CART CORE =================
      addToCart: async (product, size, userId) => {
        await api.post("/cart/add", {
          productId: product._id,
          selectedSize: size || null,
        });
        const itemPrice = Number((Number(product.price) * (100 - Number(product.discountPercentage || 0)) / 100).toFixed(2));

        set((state) => {
          const cart = Array.isArray(state.cart) ? state.cart : [];

          const existingItem = cart.find(
            (item) =>
              item.productId === product._id &&
              item.size === size
          );

          let updated;

          if (existingItem) {
            updated = cart.map((item) =>
              item.productId === product._id &&
              item.size === size
                ? { ...item, price: itemPrice, quantity: item.quantity + 1 }
                : item
            );
          } else {
            updated = [
              ...cart,
              {
                productId: product._id,
                name: product.name,
                price: itemPrice,
                image: product.image,
                category: product.category,
                size: size || null,
                quantity: 1,
              },
            ];
          }

          return { cart: updated, ownerId: userId || state.ownerId };
        });

        get().syncTotals();
      },

      removeFromCart: async (productId, size) => {
        try {
          await api.delete(`/cart/remove/${productId}`, {
            data: { selectedSize: size || null },
          });
        } catch (error) {
          toast.error(error.response?.data?.message || "Could not remove item from cart");
          return;
        }

        set((state) => ({
          cart: (state.cart || []).filter(
            (item) =>
              !(item.productId === productId && item.size === size)
          ),
        }));

        get().syncTotals();
      },

      updateQuantity: async (productId, size, quantity) => {
        if (quantity <= 0) {
          await get().removeFromCart(productId, size);
          return;
        }

        try {
          await api.put(`/cart/${productId}`, {
            quantity,
            selectedSize: size || null,
          });
        } catch (error) {
          toast.error(error.response?.data?.message || "Could not update cart quantity");
          return;
        }

        set((state) => ({
          cart: (state.cart || []).map((item) =>
            item.productId === productId && item.size === size
              ? { ...item, quantity }
              : item
          ),
        }));

        get().syncTotals();
      },

      clearCart: () => {
        set({
          cart: [],
          coupon: null,
          subtotal: 0,
          total: 0,
          discount: 0,
        });

      },

      // ================= LOAD CART (LOGIN SAFE) =================
      getCartItems: async (requestedUserId) => {
        const currentState = get();
        const userId = requestedUserId || currentState.ownerId;
        if (!userId) return;

        const localCart = currentState.ownerId && currentState.ownerId !== userId
          ? []
          : currentState.cart;
        set({
          ownerId: userId,
          ...(currentState.ownerId && currentState.ownerId !== userId ? { cart: [] } : {}),
        });

        try {
          const res = await api.get("/cart");

          let serverCart = Array.isArray(res.data) ? res.data : [];
          const localChanges = localCart.map((item) => {
            const serverItem = serverCart.find((candidate) =>
              String(candidate.productId?._id || candidate.productId) === String(item.productId) &&
              (candidate.size ?? candidate.selectedSize ?? null) === (item.size ?? item.selectedSize ?? null)
            );
            return { item, serverItem };
          }).filter(({ item, serverItem }) =>
            !serverItem || Number(serverItem.quantity) !== Number(item.quantity)
          );

          if (localChanges.length > 0) {
            await Promise.all(localChanges.map(({ item, serverItem }) => {
              const selectedSize = item.size ?? item.selectedSize ?? null;
              const quantity = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
              if (serverItem) {
                return api.put(`/cart/${item.productId}`, { quantity, selectedSize });
              }
              return api.post("/cart/add", { productId: item.productId, selectedSize, quantity });
            }));
            const refreshed = await api.get("/cart");
            serverCart = Array.isArray(refreshed.data) ? refreshed.data : [];
          }

          set({ cart: serverCart.map((item) => ({
            ...item,
            size: item.size ?? item.selectedSize ?? null,
            quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
            price: Number(item.price) || 0,
          })) });
          get().syncTotals();
        } catch (error) {
          console.log("Cart load failed", error);
          toast.error(error.response?.data?.message || "Could not restore your saved cart");
        }
      },

      // ================= INIT =================
      initializeStore: async () => {
        await get().getCartItems();},
    }),
    {
      name: "cart-storage",
      partialize: (state) => ({
        cart: state.cart,
        ownerId: state.ownerId,
      }),
      onRehydrateStorage: () => (state) => state?.normalizeCart(),
    }
  )
);

export default cartStore;
