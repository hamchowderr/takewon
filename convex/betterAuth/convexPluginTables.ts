// The convex plugin's tables, written by pluginTables.test.ts (see pluginTables.ts).
export const convexPlugin = {
  id: "convex",
  schema: {
    user: {
      fields: {
        userId: {
          type: "string",
          required: false,
          input: false,
        },
      },
    },
    jwks: {
      fields: {
        publicKey: {
          type: "string",
          required: true,
        },
        privateKey: {
          type: "string",
          required: true,
        },
        createdAt: {
          type: "date",
          required: true,
        },
        expiresAt: {
          type: "date",
          required: false,
        },
        alg: {
          type: "string",
          required: false,
        },
        crv: {
          type: "string",
          required: false,
        },
      },
    },
  },
};
