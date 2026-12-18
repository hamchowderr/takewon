// The jwt plugin's tables, written by pluginTables.test.ts (see pluginTables.ts).
export const jwtPlugin = {
  id: "jwt",
  schema: {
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
