// The organization plugin's tables, written by pluginTables.test.ts (see pluginTables.ts).
export const organizationPlugin = {
  id: "organization",
  schema: {
    organization: {
      fields: {
        name: {
          type: "string",
          required: true,
          sortable: true,
        },
        slug: {
          type: "string",
          required: true,
          unique: true,
          sortable: true,
          index: true,
        },
        logo: {
          type: "string",
          required: false,
        },
        createdAt: {
          type: "date",
          required: true,
        },
        metadata: {
          type: "string",
          required: false,
        },
      },
    },
    member: {
      fields: {
        organizationId: {
          type: "string",
          required: true,
          references: {
            model: "organization",
            field: "id",
          },
          index: true,
        },
        userId: {
          type: "string",
          required: true,
          references: {
            model: "user",
            field: "id",
          },
          index: true,
        },
        role: {
          type: "string",
          required: true,
          sortable: true,
          defaultValue: "member",
        },
        createdAt: {
          type: "date",
          required: true,
        },
      },
    },
    invitation: {
      fields: {
        organizationId: {
          type: "string",
          required: true,
          references: {
            model: "organization",
            field: "id",
          },
          index: true,
        },
        email: {
          type: "string",
          required: true,
          sortable: true,
          index: true,
        },
        role: {
          type: "string",
          required: false,
          sortable: true,
        },
        status: {
          type: "string",
          required: true,
          sortable: true,
          defaultValue: "pending",
        },
        expiresAt: {
          type: "date",
          required: true,
        },
        createdAt: {
          type: "date",
          required: true,
        },
        inviterId: {
          type: "string",
          references: {
            model: "user",
            field: "id",
          },
          required: true,
        },
      },
    },
    session: {
      fields: {
        activeOrganizationId: {
          type: "string",
          required: false,
          input: false,
        },
      },
    },
  },
};
