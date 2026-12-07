import { PRODUCT_NAME } from "@takewon/automation-core";

/** The titles of the sign-in and sign-up screens; their buttons keep the short words. */
export const HEADINGS = {
  signIn: `Sign in to ${PRODUCT_NAME}`,
  signUp: `Create your ${PRODUCT_NAME} account`,
} as const;

/** The dashboard's own words where Better Auth UI's differ: sentence case, plain, kind. */
export const LOCALIZATION = {
  auth: {
    signIn: "Sign in",
    signUp: "Create account",
    signOut: "Sign out",
    forgotPassword: "Reset your password",
    resetPassword: "Choose a new password",
    verifyEmail: "Confirm your email address",
    email: "Email address",
    emailPlaceholder: "",
    name: "Your name",
    namePlaceholder: "",
    passwordPlaceholder: "",
    newPasswordPlaceholder: "",
    needToCreateAnAccount: "New here?",
    checkYourEmail: "We sent you a link. Open it to confirm your address and you're signed in.",
    verificationEmailSent: "A new link is on its way.",
    resetLinkSentTo: "If {{email}} has an account, a link to choose a new password is on its way.",
    passwordResetSuccessDescription: "Password changed. Sign in with the new one.",
    invalidResetPasswordToken: "This link no longer works. Reset links work once, for one hour.",
  },
  settings: {
    currentPasswordPlaceholder: "",
    userProfile: "Profile",
    avatar: "Photo",
    changeAvatar: "Change Photo",
    uploadAvatar: "Upload a Photo",
    deleteAvatar: "Remove Photo",
    avatarChangedSuccess: "Photo updated.",
    avatarDeletedSuccess: "Photo removed.",
    changeEmail: "Email Address",
    changeEmailSuccess:
      "Check your inbox: approve the change from your current address, then confirm the new one.",
    changePassword: "Password",
    changePasswordSuccess: "Password changed. Your other devices were signed out.",
    activeSessions: "Where You're Signed In",
    currentSession: "This Device",
    revokeSession: "Sign Out This Device",
    revokeSessionSuccess: "That device is signed out.",
    signOutOtherDevicesSuccess: "Every other device is signed out.",
    linkedAccounts: "Sign In With",
    // Better Auth UI's buttons, in Title Case like every other button here.
    saveChanges: "Save Changes",
    updateEmail: "Update Email",
    updatePassword: "Update Password",
    setPassword: "Set Password",
    dangerZone: "Danger Zone",
    reauthenticationTitle: "Sign In Again",
    reauthenticationAction: "Sign In Again",
    signOutOtherDevices: "Sign Out Other Devices",
    signOutEverywhere: "Sign Out Everywhere",
  },
} as const;

/** Deleting your own account (Settings > Account > Password And Devices). */
export const DELETE_ACCOUNT_WORDS = {
  deleteAccount: "Delete Account",
  deleteAccountDescription:
    "Deletes your account and signs you out everywhere. This can't be undone.",
  deleteUserSuccess: "Your account is deleted.",
  deleteUserVerificationSent: "Check your email to confirm deleting your account.",
};

/** Changing someone's role or taking them off a team (Settings > Members). */
export const TEAM_MEMBER_WORDS = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  changeMemberRole: "Change Role",
  changeMemberRoleDescription:
    "Owners and admins change the team's settings and its people. Only owners can delete the team or change another owner.",
  selectAtLeastOneRole: "Choose a role.",
  memberRoleUpdated: "Role changed.",
  removeMember: "Remove From Team",
  removeMemberWarning: "They lose access to this team right away.",
  memberRemoved: "Removed from the team.",
  onlyOwnerActionDisabled: "Make someone else an owner first.",
};
