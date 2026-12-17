const { PrismaClient, Role, ContractType, Discipline, DrawingStatus, DrawingFileType, TeamRole, ReportStatus } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting database seeding...');

  const hashedPassword = await bcrypt.hash('Admin@estima2026!', 10);
  const adminEmail = 'admin@estimapp.io';

  let adminUser = await prisma.user.findUnique({
    where: { email: adminEmail },
  });

  if (!adminUser) {
    adminUser = await prisma.user.create({
      data: {
        firstName: 'System',
        lastName: 'Admin',
        email: adminEmail,
        phone: '+250788000000',
        role: Role.ADMIN,
        isActive: true,
        localAuth: {
          create: {
            password: hashedPassword,
            verified: true,
          },
        },
      },
    });
    console.log(`👤 Created Admin User: ${adminUser.email}`);
  } else {
    console.log(`👤 Admin User already exists: ${adminUser.email}`);
  }

  // Rate items
  const rateItemsData = [
    { code: 'SW', description: 'Stone/Masonry Wall', unit: 'm²', rate: 35 },
    { code: 'SLA', description: 'Concrete Slab', unit: 'm²', rate: 28 },
    { code: 'COL', description: 'Reinforced Concrete Column', unit: 'm³', rate: 120 },
    { code: 'BMR', description: 'Reinforced Concrete Beam', unit: 'm³', rate: 95 },
    { code: 'RT', description: 'Roof Structure', unit: 'm²', rate: 40 },
  ];

  for (const item of rateItemsData) {
    await prisma.rateItem.upsert({
      where: { code: item.code },
      update: { rate: item.rate },
      create: item,
    });
  }
  console.log(`📊 Seeded ${rateItemsData.length} rate items.`);

  // Template
  const template = await prisma.estimationTemplate.create({
    data: {
      name: 'Standard Commercial Building Template',
      description: 'Standard workflow template for multi-storey commercial construction',
      createdById: adminUser.id,
      tasks: {
        create: [
          { title: 'Site Preparation & Excavation', defaultRate: 2000, order: 1 },
          { title: 'Substructure & Foundation', defaultRate: 150000, order: 2 },
          { title: 'Superstructure (Columns, Beams, Slabs)', defaultRate: 160000, order: 3 },
          { title: 'Roofing & Drainage', defaultRate: 23000, order: 4 },
          { title: 'Finishes (Plaster, Tiling, Painting)', defaultRate: 10000, order: 5 },
        ],
      },
    },
  });
  console.log(`📋 Seeded estimation template: ${template.name}`);

  // Team
  const team = await prisma.team.create({
    data: {
      name: 'Estima Core Estimators',
      ownerId: adminUser.id,
      members: {
        create: [
          {
            userId: adminUser.id,
            role: TeamRole.ESTIMATOR,
          },
        ],
      },
    },
  });
  console.log(`👥 Seeded team: ${team.name}`);

  // Project
  const project = await prisma.project.create({
    data: {
      name: 'RP KIGALI NEW BLOCK',
      client: 'RP KIGALI',
      location: 'Kigali, Kicukiro',
      projectType: 'Commercial',
      contractType: ContractType.BOQ,
      startDate: new Date('2026-08-01'),
      completionDate: new Date('2027-06-30'),
      estimatorName: 'System Admin',
      createdById: adminUser.id,

      boqItems: {
        create: [
          {
            itemNo: '1.1',
            description: 'Site clearance and grubbing',
            unit: 'm²',
            quantity: 650,
            materialRate: 0,
            laborRate: 800,
            equipmentRate: 1200,
            totalRate: 2000,
            amount: 650 * 2000,
            section: 'Preliminary Works',
          },
          {
            itemNo: '2.1',
            description: 'Reinforced concrete strip foundation C25',
            unit: 'm³',
            quantity: 186,
            materialRate: 125000,
            laborRate: 18000,
            equipmentRate: 7000,
            totalRate: 150000,
            amount: 186 * 150000,
            section: 'Substructure',
          },
        ],
      },

      mtoItems: {
        create: [
          {
            materialName: 'Cement OPC 42.5N',
            specification: '50kg bags',
            unit: 'Bags',
            quantity: 2400,
            deliveryLocation: 'Kicukiro Site',
            requiredDate: new Date('2026-08-15'),
          },
        ],
      },

      laborCosts: {
        create: [
          {
            trade: 'Mason',
            activity: 'Stone masonry wall construction',
            productivityRate: 3.5,
            manHours: 960,
            laborRatePerHour: 2500,
            totalLaborCost: 960 * 2500,
          },
        ],
      },

      equipmentCosts: {
        create: [
          {
            equipmentName: 'Concrete Mixer (350L)',
            capacity: '350 litres',
            hireRatePerDay: 55000,
            durationDays: 45,
            fuelCost: 250000,
            operatorCost: 180000,
            totalCost: 45 * 55000 + 250000 + 180000,
          },
        ],
      },

      rateAnalyses: {
        create: [
          {
            boqItemNo: '2.1',
            description: 'Reinforced concrete strip foundation C25',
            unit: 'm³',
            materialCost: 125000,
            laborCost: 18000,
            equipmentCost: 7000,
            wastage: 5,
            overheads: 8,
            profitPercent: 12,
            finalUnitRate: 150000,
          },
        ],
      },

      specifications: {
        create: [
          {
            specSection: '03 30 00',
            description: 'Cast-in-Place Concrete (C25 grade)',
            discipline: Discipline.STRUCT,
            revision: 'Rev 01',
            remarks: 'Use OPC 42.5N',
          },
        ],
      },

      drawings: {
        create: [
          {
            drawingNo: 'STR-01',
            title: 'Foundation & Structural Layout',
            discipline: Discipline.STRUCT,
            revision: 'Rev 01',
            issueDate: new Date('2026-07-15'),
            scale: '1:100',
            status: DrawingStatus.ISSUED,
            fileUrl: 'uploads/sample-structural.ifc',
            fileType: DrawingFileType.IFC,
            length: 12.5,
            width: 8.4,
            height: 3.2,
            dimensionSheets: {
              create: [
                {
                  code: 'SLA',
                  description: 'Ground Floor Concrete Slab',
                  unit: 'm²',
                  rate: 28,
                  quantity: 105,
                  total: 2940,
                  length: 12.5,
                  width: 8.4,
                },
              ],
            },
          },
        ],
      },

      reports: {
        create: [
          {
            totalAmount: 1500000,
            filePath: 'reports/initial-valuation.pdf',
            status: ReportStatus.GENERATED,
            generatedById: adminUser.id,
          },
        ],
      },
    },
  });

  console.log(`🏢 Seeded project successfully: ${project.name}`);
  console.log('✨ Database seeding completed with data across all tables!');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
