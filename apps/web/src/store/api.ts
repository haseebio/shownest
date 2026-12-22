import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import {
  clearRefreshToken,
  getRefreshToken,
  setRefreshToken,
} from "@/lib/auth-storage";
import { API_URL } from "@/lib/config";
import type {
  AgencySettings,
  AnalyticsOverview,
  AuditLogResponse,
  FollowUpListResponse,
  FollowUpQuery,
  Lead,
  LeadDetailResponse,
  LeadListResponse,
  LeadQuery,
  LeadStatus,
  LeadsDailyResponse,
  Listing,
  ListingInput,
  ListingListResponse,
  ListingQuery,
  MarketStatsResponse,
  SessionResponse,
  User,
  Viewing,
  ViewingInput,
  ViewingListResponse,
  ViewingQuery,
  ViewingStatus,
} from "@/lib/types";
import { clearAuth, setAccessToken } from "./auth-slice";

type Dispatch = (action: unknown) => unknown;

// ---------------------------------------------------------------------------
// Silent refresh with a shared promise.
//
// Refresh tokens are single-use: if two dashboard queries 401 at the same
// time and both POST /auth/refresh, the second one replays a spent token,
// which the api treats as theft and kills the whole session. So every
// concurrent caller awaits ONE in-flight refresh.
// ---------------------------------------------------------------------------
let refreshPromise: Promise<boolean> | null = null;

export function refreshSession(dispatch: Dispatch): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = getRefreshToken();
      if (!refreshToken) return false;
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as {
          accessToken: string;
          refreshToken: string;
        };
        setRefreshToken(data.refreshToken);
        dispatch(setAccessToken(data.accessToken));
        return true;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** Full logout on refresh failure: storage, Redux, RTK cache, redirect. */
function forceLogout(dispatch: Dispatch) {
  clearRefreshToken();
  dispatch(clearAuth());
  dispatch(api.util.resetApiState());
  if (
    typeof window !== "undefined" &&
    window.location.pathname.startsWith("/dashboard")
  ) {
    window.location.assign("/login");
  }
}

const baseQuery = fetchBaseQuery({
  baseUrl: API_URL,
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as { auth: { accessToken: string | null } }).auth
      .accessToken;
    if (token) headers.set("authorization", `Bearer ${token}`);
    return headers;
  },
});

// Auth endpoints must never trigger the refresh-retry loop: a 401 from
// /auth/login means "wrong password", not "expired access token".
const NO_REAUTH_PATHS = [
  "/auth/login",
  "/auth/signup",
  "/auth/refresh",
  "/auth/logout",
  "/auth/google/status",
];

const baseQueryWithReauth: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, apiCtx, extraOptions) => {
  let result = await baseQuery(args, apiCtx, extraOptions);
  const url = typeof args === "string" ? args : args.url;
  if (
    result.error?.status === 401 &&
    !NO_REAUTH_PATHS.some((path) => url.startsWith(path))
  ) {
    const refreshed = await refreshSession(apiCtx.dispatch as Dispatch);
    if (refreshed) {
      result = await baseQuery(args, apiCtx, extraOptions);
    } else {
      forceLogout(apiCtx.dispatch as Dispatch);
    }
  }
  return result;
};

/**
 * Authenticated raw fetch for the Phase 4 calls RTK Query cannot express
 * cleanly (multipart upload, CSV import). Same contract as
 * baseQueryWithReauth: attach the in-memory access token, on 401 run the
 * shared-promise refresh and retry exactly once, force logout if the
 * refresh fails. The token is read from the store on every attempt so the
 * retry uses the freshly rotated one. FormData bodies are reusable across
 * the retry.
 */
export interface AuthedFetchStore {
  dispatch: Dispatch;
  getState: () => { auth: { accessToken: string | null } };
}

export async function fetchWithReauth(
  store: AuthedFetchStore,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const attempt = () => {
    const token = store.getState().auth.accessToken;
    const headers = new Headers(init.headers);
    if (token) headers.set("authorization", `Bearer ${token}`);
    return fetch(`${API_URL}${path}`, { ...init, headers });
  };
  let res = await attempt();
  if (res.status === 401) {
    const refreshed = await refreshSession(store.dispatch);
    if (refreshed) {
      res = await attempt();
    } else {
      forceLogout(store.dispatch);
    }
  }
  return res;
}

function listingQueryString(query: ListingQuery): string {
  const params = new URLSearchParams();
  if (query.area) params.set("area", query.area);
  if (query.type) params.set("type", query.type);
  if (query.purpose) params.set("purpose", query.purpose);
  if (query.status) params.set("status", query.status);
  if (query.minPrice !== undefined)
    params.set("minPrice", String(query.minPrice));
  if (query.maxPrice !== undefined)
    params.set("maxPrice", String(query.maxPrice));
  params.set("limit", String(query.limit));
  params.set("offset", String(query.offset));
  return params.toString();
}

function leadQueryString(query: LeadQuery): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.source) params.set("source", query.source);
  params.set("limit", String(query.limit));
  params.set("offset", String(query.offset));
  return params.toString();
}

function viewingQueryString(query: ViewingQuery): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  params.set("limit", String(query.limit));
  params.set("offset", String(query.offset));
  return params.toString();
}

function followUpQueryString(query: FollowUpQuery): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  params.set("limit", String(query.limit));
  params.set("offset", String(query.offset));
  return params.toString();
}

export const api = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithReauth,
  // Polling fallback when the realtime socket is offline (Phase 3).
  refetchOnFocus: true,
  tagTypes: [
    "Listing",
    "Lead",
    "Viewing",
    "FollowUp",
    "Settings",
    "Analytics",
    "AuditLog",
  ],
  endpoints: (build) => ({
    signup: build.mutation<
      SessionResponse,
      { name: string; email: string; password: string; agencyName?: string }
    >({
      query: (body) => ({ url: "/auth/signup", method: "POST", body }),
    }),
    login: build.mutation<SessionResponse, { email: string; password: string }>(
      {
        query: (body) => ({ url: "/auth/login", method: "POST", body }),
      },
    ),
    getMe: build.query<{ user: User }, void>({
      query: () => "/auth/me",
    }),
    getGoogleStatus: build.query<{ enabled: boolean; message?: string }, void>({
      query: () => "/auth/google/status",
    }),
    listListings: build.query<ListingListResponse, ListingQuery>({
      query: (query) => `/listings?${listingQueryString(query)}`,
      providesTags: ["Listing"],
    }),
    getListing: build.query<{ listing: Listing }, string>({
      query: (id) => `/listings/${id}`,
      providesTags: (_result, _error, id) => [{ type: "Listing", id }],
    }),
    createListing: build.mutation<{ listing: Listing }, ListingInput>({
      query: (body) => ({ url: "/listings", method: "POST", body }),
      invalidatesTags: ["Listing"],
    }),
    updateListing: build.mutation<
      { listing: Listing },
      { id: string; body: Partial<ListingInput> }
    >({
      query: ({ id, body }) => ({
        url: `/listings/${id}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["Listing"],
    }),
    deleteListing: build.mutation<void, string>({
      query: (id) => ({ url: `/listings/${id}`, method: "DELETE" }),
      invalidatesTags: ["Listing"],
    }),
    listLeads: build.query<LeadListResponse, LeadQuery>({
      query: (query) => `/leads?${leadQueryString(query)}`,
      providesTags: ["Lead"],
    }),
    getLead: build.query<LeadDetailResponse, string>({
      query: (id) => `/leads/${id}`,
      providesTags: (_result, _error, id) => [{ type: "Lead", id }],
    }),
    updateLeadStatus: build.mutation<
      { lead: Lead },
      { id: string; status: LeadStatus }
    >({
      query: ({ id, status }) => ({
        url: `/leads/${id}`,
        method: "PATCH",
        body: { status },
      }),
      // General tag: refreshes the list, the detail, and the dashboard count.
      invalidatesTags: ["Lead"],
    }),
    listViewings: build.query<ViewingListResponse, ViewingQuery>({
      query: (query) => `/viewings?${viewingQueryString(query)}`,
      providesTags: ["Viewing"],
    }),
    createViewing: build.mutation<{ viewing: Viewing }, ViewingInput>({
      query: (body) => ({ url: "/viewings", method: "POST", body }),
      // Booking can move the lead to "booked" server-side too.
      invalidatesTags: ["Viewing", "Lead"],
    }),
    updateViewingStatus: build.mutation<
      { viewing: Viewing },
      { id: string; status: ViewingStatus }
    >({
      query: ({ id, status }) => ({
        url: `/viewings/${id}`,
        method: "PATCH",
        body: { status },
      }),
      invalidatesTags: ["Viewing"],
    }),
    listFollowUps: build.query<FollowUpListResponse, FollowUpQuery>({
      query: (query) => `/follow-ups?${followUpQueryString(query)}`,
      providesTags: ["FollowUp"],
    }),
    getSettings: build.query<AgencySettings, void>({
      query: () => "/settings",
      providesTags: ["Settings"],
    }),
    updateWhatsappSettings: build.mutation<
      AgencySettings,
      { phoneNumberId: string }
    >({
      query: (body) => ({ url: "/settings/whatsapp", method: "PATCH", body }),
      invalidatesTags: ["Settings"],
    }),
    getAnalyticsOverview: build.query<AnalyticsOverview, void>({
      query: () => "/analytics/overview",
      providesTags: ["Analytics"],
    }),
    getLeadsDaily: build.query<LeadsDailyResponse, number>({
      query: (days) => `/analytics/leads-daily?days=${days}`,
      providesTags: ["Analytics"],
    }),
    getMarketStats: build.query<MarketStatsResponse, void>({
      query: () => "/analytics/market",
      providesTags: ["Analytics"],
    }),
    getAuditLog: build.query<
      AuditLogResponse,
      { limit: number; offset: number }
    >({
      query: ({ limit, offset }) =>
        `/audit-log?limit=${limit}&offset=${offset}`,
      providesTags: ["AuditLog"],
    }),
  }),
});

export const {
  useSignupMutation,
  useLoginMutation,
  useGetMeQuery,
  useGetGoogleStatusQuery,
  useListListingsQuery,
  useGetListingQuery,
  useCreateListingMutation,
  useUpdateListingMutation,
  useDeleteListingMutation,
  useListLeadsQuery,
  useGetLeadQuery,
  useUpdateLeadStatusMutation,
  useListViewingsQuery,
  useCreateViewingMutation,
  useUpdateViewingStatusMutation,
  useListFollowUpsQuery,
  useGetSettingsQuery,
  useUpdateWhatsappSettingsMutation,
  useGetAnalyticsOverviewQuery,
  useGetLeadsDailyQuery,
  useGetMarketStatsQuery,
  useGetAuditLogQuery,
} = api;
