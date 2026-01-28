const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const crypto = require('crypto');

async function main() {
    console.log('--- RESETTING & SEEDING DATABASE ---');

    // Clear everything
    await prisma.vote.deleteMany({});
    await prisma.token.deleteMany({});
    await prisma.round.deleteMany({});
    await prisma.event.deleteMany({});

    // 1. Create Event
    const event = await prisma.event.upsert({
        where: { id: 'internal-event-id' },
        update: { name: 'Gala Anual 2026' },
        create: {
            id: 'internal-event-id',
            name: 'Gala Anual 2026'
        }
    });
    console.log('Event created:', event.name);

    // 2. Create 30 Rounds
    const rounds = [];
    for (let i = 1; i <= 30; i++) {
        rounds.push({ title: `Ronda ${i}`, orderIndex: i });
    }

    for (const r of rounds) {
        await prisma.round.upsert({
            where: { id: `round-${r.orderIndex}` },
            update: { title: r.title, orderIndex: r.orderIndex },
            create: {
                id: `round-${r.orderIndex}`,
                eventId: event.id,
                title: r.title,
                orderIndex: r.orderIndex,
                status: 'draft'
            }
        });
    }
    console.log('Rounds created:', rounds.length);

    // 3. Create 1200 Tokens
    console.log('Generating 1200 tokens...');
    const tokenData = [];
    for (let i = 1; i <= 1200; i++) {
        // Generate a non-guessable 8-char token
        const tokenId = crypto.randomBytes(4).toString('hex').toUpperCase();
        tokenData.push({
            id: tokenId,
            eventId: event.id,
            metadata: { seat: `S-${i}`, batch: 'A' }
        });
    }

    // Batch insert for performance
    await prisma.token.createMany({
        data: tokenData
    });

    console.log('Seed completed successfully!');
    console.log('Sample Voter URL: http://localhost:5173/?t=' + tokenData[0].id);
    console.log('Admin URL: http://localhost:5173/?admin=true');
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
