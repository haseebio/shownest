import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@as-integrations/express4";
import type { RequestHandler } from "express";
import { GraphQLError } from "graphql";
import { getOverview, leadsDaily, marketStats } from "../analytics/repo.js";
import { verifyAccessToken } from "../auth/tokens.js";
import { config } from "../config.js";

// Phase 4 GraphQL: read-only mirror of the analytics REST shapes.
// Same Bearer JWT auth as REST; tenant comes from the token, never args.
// No mutations. Introspection off in production.

interface GqlContext {
  tenantId: string;
  userId: string;
  role: string;
}

const typeDefs = `#graphql
  type LeadStatusCounts {
    new: Int!
    qualifying: Int!
    qualified: Int!
    booked: Int!
    lost: Int!
  }
  type LeadSourceCounts {
    whatsapp: Int!
    web: Int!
    widget: Int!
  }
  type ViewingStatusCounts {
    booked: Int!
    confirmed: Int!
    completed: Int!
    no_show: Int!
    cancelled: Int!
  }
  type ListingStatusCounts {
    draft: Int!
    active: Int!
    paused: Int!
    sold: Int!
    rented: Int!
  }
  type FollowUpStatusCounts {
    pending: Int!
    sent: Int!
    failed: Int!
    cancelled: Int!
  }
  type Overview {
    leadsTotal: Int!
    leadsByStatus: LeadStatusCounts!
    leadsBySource: LeadSourceCounts!
    viewingsTotal: Int!
    viewingsByStatus: ViewingStatusCounts!
    conversionRate: Float!
    avgLeadScore: Float
    listingsByStatus: ListingStatusCounts!
    followUpsByStatus: FollowUpStatusCounts!
  }
  type DailyCount {
    date: String!
    count: Int!
  }
  type MarketStat {
    area: String!
    type: String!
    purpose: String!
    medianPriceAed: Float!
    listingCount: Int!
  }
  type Query {
    overview: Overview!
    leadsDaily(days: Int): [DailyCount!]!
    marketStats: [MarketStat!]!
  }
`;

const resolvers = {
  Query: {
    overview: (_parent: unknown, _args: unknown, ctx: GqlContext) =>
      getOverview(ctx.tenantId),
    leadsDaily: (
      _parent: unknown,
      args: { days?: number | null },
      ctx: GqlContext,
    ) => {
      const days = args.days ?? 30;
      if (!Number.isInteger(days) || days < 7 || days > 90) {
        throw new GraphQLError("days must be an integer between 7 and 90", {
          extensions: { code: "BAD_USER_INPUT" },
        });
      }
      return leadsDaily(ctx.tenantId, days);
    },
    marketStats: (_parent: unknown, _args: unknown, ctx: GqlContext) =>
      marketStats(ctx.tenantId),
  },
};

// Apollo must be started before its express middleware is used, but
// createApp() is synchronous. Lazy-init on first request and delegate.
let middlewarePromise: Promise<RequestHandler> | null = null;

function getMiddleware(): Promise<RequestHandler> {
  if (!middlewarePromise) {
    middlewarePromise = (async () => {
      const server = new ApolloServer<GqlContext>({
        typeDefs,
        resolvers,
        introspection: config.NODE_ENV !== "production",
        formatError: (formatted) => {
          const extensions = { ...(formatted.extensions ?? {}) };
          delete extensions.stacktrace;
          return { ...formatted, extensions };
        },
      });
      await server.start();
      return expressMiddleware(server, {
        context: async ({ req }): Promise<GqlContext> => {
          const header = req.headers.authorization;
          if (!header?.startsWith("Bearer ")) {
            throw new GraphQLError("Missing bearer token", {
              extensions: { code: "UNAUTHENTICATED", http: { status: 401 } },
            });
          }
          try {
            const claims = verifyAccessToken(header.slice("Bearer ".length));
            return {
              tenantId: claims.tenantId,
              userId: claims.sub,
              role: claims.role,
            };
          } catch {
            throw new GraphQLError("Invalid or expired access token", {
              extensions: { code: "UNAUTHENTICATED", http: { status: 401 } },
            });
          }
        },
      }) as RequestHandler;
    })();
  }
  return middlewarePromise;
}

export const graphqlHandler: RequestHandler = (req, res, next) => {
  getMiddleware()
    .then((mw) => mw(req, res, next))
    .catch(next);
};
