#!/usr/bin/env ts-node

import { connectToDatabase, COLLECTIONS } from '../lib/database';
import * as fs from 'fs';
import { selectRosterFields } from './roster-fields';

/**
 * Import roster profiles while retaining the existing account identities and credentials.
 */

interface UserDocument {
  _id?: string;
  email: string;
  firstName?: string;
  lastName?: string;
  isFirst?: boolean;
  [key: string]: any;
}

interface UsersExport {
  collection: string;
  exportDate: string;
  documentCount: number;
  documents: UserDocument[];
}

async function uploadUsersToMongo(jsonFilePath: string): Promise<void> {
  console.log(`📖 Reading users from: ${jsonFilePath}`);
  
  try {
    // Connect to database
    console.log('🔌 Connecting to MongoDB...');
    const { db } = await connectToDatabase();
    console.log('✅ Connected to database successfully!');
    
    // Read the JSON file
    const content = fs.readFileSync(jsonFilePath, 'utf8');
    const data: UsersExport = JSON.parse(content);
    
    console.log(`📊 Found ${data.documents.length} users in JSON file`);
    
    const users = db.collection(COLLECTIONS.USERS);
    for (const row of data.documents) {
      const email = row.email?.trim().toLowerCase();
      if (!email) throw new Error('A roster row is missing its email');
      const profile = selectRosterFields(row);
      for (const key of ['_id', 'id', 'isFirst']) delete profile[key];
      // Preserve an existing learner's identity, password and pending setup link.
      await users.updateOne(
        { email },
        { $set: { ...profile, email, accountEmailKey: email }, $setOnInsert: { isFirst: true } },
        { upsert: true, collation: { locale: 'en', strength: 2 } },
      );
    }
    console.log(`Imported ${data.documents.length} roster entries.`);
  } catch (error) {
    console.error('❌ Error uploading users to MongoDB:', error);
    throw error;
  }
}

async function main() {
  try {
    const jsonFilePath = './exports/users_cleaned.json';
    
    // Check if file exists
    if (!fs.existsSync(jsonFilePath)) {
      console.error(`❌ File not found: ${jsonFilePath}`);
      console.log('Please make sure the users_cleaned.json file exists in the exports directory.');
      process.exit(1);
    }
    
    console.log('🚀 Starting MongoDB users upload process...');
    
    await uploadUsersToMongo(jsonFilePath);
    
    console.log('\n✨ Users upload completed successfully!');
    console.log('🎉 Your MongoDB users collection has been updated with the cleaned data.');
    
  } catch (error) {
    console.error('❌ Upload failed:', error);
    process.exit(1);
  }
}

// Run the script
if (typeof require !== 'undefined' && require.main === module) {
  main().catch(console.error);
}

export { uploadUsersToMongo };
