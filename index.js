const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Rate limiting to prevent abuse
const voteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per window
    message: "Too many requests from this IP, please try again later."
});

// --- VOTER ENDPOINTS ---

// Identify token and get current active round
app.get('/api/active-round', async (req, res) => {
    const { tokenId } = req.query;

    try {
        const token = await prisma.token.findUnique({
            where: { id: tokenId },
            include: { event: true }
        });

        if (!token || token.status !== 'active') {
            return res.status(403).json({ error: 'Invalid or disabled token' });
        }

        const activeRound = await prisma.round.findFirst({
            where: { eventId: token.eventId, status: 'open' },
            orderBy: { orderIndex: 'asc' }
        });

        // Check if user has already voted in this round
        let hasVoted = false;
        let currentVote = null;
        if (activeRound) {
            const vote = await prisma.vote.findUnique({
                where: {
                    roundId_tokenId: {
                        roundId: activeRound.id,
                        tokenId: token.id
                    }
                }
            });
            hasVoted = !!vote;
            currentVote = vote ? vote.choice : null;
        }

        res.json({
            event: token.event,
            round: activeRound,
            hasVoted,
            currentVote
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Submit a vote
app.post('/api/vote', voteLimiter, async (req, res) => {
    const { tokenId, roundId, choice } = req.body;

    try {
        const round = await prisma.round.findUnique({ where: { id: roundId } });
        if (!round || round.status !== 'open') {
            return res.status(400).json({ error: 'This round is not open for voting' });
        }

        const token = await prisma.token.findUnique({ where: { id: tokenId } });
        if (!token || token.status !== 'active') {
            return res.status(403).json({ error: 'Invalid or disabled token' });
        }

        // Upsert vote (Allow change while open / Idempotency)
        const vote = await prisma.vote.upsert({
            where: {
                roundId_tokenId: {
                    roundId,
                    tokenId
                }
            },
            update: {
                choice,
                updatedAt: new Date()
            },
            create: {
                roundId,
                tokenId,
                choice
            }
        });

        res.json({ success: true, vote });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// --- OPERATOR ENDPOINTS ---

// Get all rounds for an event
app.get('/api/admin/rounds', async (req, res) => {
    const { eventId } = req.query;
    try {
        const rounds = await prisma.round.findMany({
            where: { eventId },
            orderBy: { orderIndex: 'asc' }
        });
        res.json(rounds);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Control round status
app.post('/api/admin/round/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status } = req.body; // draft, open, closed

    try {
        // If opening, ensure no other round is open in the same event
        if (status === 'open') {
            const currentRound = await prisma.round.findUnique({ where: { id } });
            await prisma.round.updateMany({
                where: { eventId: currentRound.eventId, status: 'open' },
                data: { status: 'closed' }
            });
        }

        const updatedRound = await prisma.round.update({
            where: { id },
            data: { status }
        });

        res.json(updatedRound);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get live results for a round
app.get('/api/admin/round/:id/results', async (req, res) => {
    const { id } = req.params;

    try {
        const results = await prisma.vote.groupBy({
            by: ['choice'],
            where: { roundId: id },
            _count: { _all: true }
        });

        const totalVotes = await prisma.vote.count({ where: { roundId: id } });

        res.json({
            roundId: id,
            totalVotes,
            breakdown: results.reduce((acc, curr) => {
                acc[curr.choice] = curr._count._all;
                return acc;
            }, { yes: 0, no: 0 })
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get recent tokens (for demo/testing)
app.get('/api/admin/tokens', async (req, res) => {
    try {
        const tokens = await prisma.token.findMany({
            take: 20,
            orderBy: { createdAt: 'desc' }
        });
        res.json(tokens);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
