#!/usr/bin/env ts-node

import { connectToDatabase, COLLECTIONS } from '../lib/database';

interface UserDocument {
  email: string;
  firstName: string;
  lastName: string;
  isFirst: boolean;
  id?: string;
}

async function addUsers(): Promise<void> {
  console.log('🔌 Connecting to MongoDB...');
  
  try {
    const { db } = await connectToDatabase();
    console.log('✅ Connected to database successfully!');
    
    // Define all users to add
    const users: UserDocument[] = [
      {
        email: 'itaialon12@gmail.com',
        firstName: 'איתי',
        lastName: 'אלון',
        isFirst: true,
        id: '209422609'
      },
      {
        email: 'edenetinger7@gmail.com',
        firstName: 'עדן',
        lastName: 'אטינגר',
        isFirst: true,
        id: '209205061'
      },
      {
        email: 'tamaratshenkar@gmail.com',
        firstName: 'תמרה',
        lastName: 'תורן-היבלר',
        isFirst: true,
        id: '205646425'
      },
      {
        email: 'lotan3600@gmail.com',
        firstName: 'לוטן',
        lastName: 'חדד',
        isFirst: true
      },
      {
        email: 'yaelcohen318@gmail.com',
        firstName: 'יעל',
        lastName: 'כהן',
        isFirst: true
      }
    ];
    
    console.log(`📤 Adding ${users.length} users to MongoDB...`);
    
    // Check if users already exist by email
    for (const user of users) {
      const existingUser = await db.collection(COLLECTIONS.USERS).findOne({ email: user.email });
      
      if (existingUser) {
        console.log(`⚠️  User with email ${user.email} already exists, skipping...`);
      } else {
        // Insert user
        const result = await db.collection(COLLECTIONS.USERS).insertOne({ ...user, accountEmailKey: user.email.trim().toLowerCase() });
        console.log(`✅ Added user: ${user.firstName} ${user.lastName} (${user.email}) - ID: ${result.insertedId}`);
      }
    }
    
    // Verify the insertion
    console.log('\n🔍 Verifying users in database...');
    for (const user of users) {
      const found = await db.collection(COLLECTIONS.USERS).findOne({ email: user.email });
      if (found) {
        console.log(`✅ Verified: ${found.firstName} ${found.lastName} (${found.email})`);
      } else {
        console.log(`❌ Not found: ${user.email}`);
      }
    }
    
    const totalCount = await db.collection(COLLECTIONS.USERS).countDocuments();
    console.log(`\n📊 Total users in collection: ${totalCount}`);
    
  } catch (error) {
    console.error('❌ Error adding users to MongoDB:', error);
    throw error;
  }
}

async function main() {
  try {
    console.log('🚀 Starting process to add users to MongoDB...\n');
    await addUsers();
    console.log('\n✨ Users added successfully!');
  } catch (error) {
    console.error('❌ Process failed:', error);
    process.exit(1);
  }
}

// Run the script
if (typeof require !== 'undefined' && require.main === module) {
  main().catch(console.error);
}

export { addUsers };

