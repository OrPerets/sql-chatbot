import { config } from 'dotenv'
import { resolve } from 'path'
import { connectToDatabase, COLLECTIONS } from '../lib/database'
import { getUsersService } from '../lib/users'
import { getHomeworkSetById } from '../lib/homework'
import { getRenderedQuestionsForStudent } from '../lib/student-questions'
import { generateSubmissionPdfWithFeedback } from '../lib/submission-pdf'
import { sendEmail } from '../app/utils/email-service'

// Load environment variables from .env.local or .env
config({ path: resolve(process.cwd(), '.env.local') })
config({ path: resolve(process.cwd(), '.env') })

// Usage: npx tsx scripts/resend-emails-to-all-submissions-with-feedback.ts <homeworkSetId> [--exclude-student <email>]...
async function resendEmailsToAllSubmissionsWithFeedback() {
  const args = process.argv.slice(2)

  if (args.length === 0) {
    console.log('Usage:')
    console.log('  npx tsx scripts/resend-emails-to-all-submissions-with-feedback.ts <homeworkSetId> [--exclude-student <email>]...')
    console.log('\nExample:')
    console.log('  npx tsx scripts/resend-emails-to-all-submissions-with-feedback.ts 693d8a930a7ebe39f7099c88')
    console.log('  npx tsx scripts/resend-emails-to-all-submissions-with-feedback.ts 693d8a930a7ebe39f7099c88 --exclude-student rotemtzubara1@gmail.com')
    process.exit(1)
  }

  const homeworkSetId = args[0]
  const excludeStudentEmails = args
    .map((arg, index) => arg === '--exclude-student' ? args[index + 1] : null)
    .filter((email): email is string => Boolean(email))
    .map(email => email.toLowerCase())

  // Check SMTP configuration
  const requiredEnvVars = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']
  const missingVars = requiredEnvVars.filter(varName => !process.env[varName])

  if (missingVars.length > 0) {
    console.error('❌ Missing SMTP environment variables:')
    missingVars.forEach(varName => console.error(`   - ${varName}`))
    process.exit(1)
  }

  console.log('✅ SMTP configuration found')
  console.log(`   Host: ${process.env.SMTP_HOST}`)
  console.log(`   Port: ${process.env.SMTP_PORT}`)
  console.log(`   From: ${process.env.SMTP_FROM}\n`)

  if (excludeStudentEmails.length > 0) {
    console.log(`🚫 Excluding students:`)
    excludeStudentEmails.forEach(email => console.log(`   - ${email}`))
    console.log('')
  }

  try {
    const { db, client } = await connectToDatabase()
    const usersService = await getUsersService()
    // Get homework set info
    const homeworkSet = await getHomeworkSetById(homeworkSetId)
    if (!homeworkSet) {
      console.error(`❌ Homework set not found: ${homeworkSetId}`)
      process.exit(1)
    }

    console.log(`📚 Homework: ${homeworkSet.title || homeworkSetId}\n`)

    // Get all submitted submissions for this homework set
    const submissions = await db.collection(COLLECTIONS.SUBMISSIONS).find({
      homeworkSetId: homeworkSetId,
      status: { $in: ['submitted', 'graded'] }
    }).toArray()

    console.log(`📋 Found ${submissions.length} submitted submission(s)\n`)

    if (submissions.length === 0) {
      console.log('✅ No submissions to process')
      await client.close()
      process.exit(0)
    }

    // Get excluded user IDs if provided.
    const excludedUserIds = new Set<string>()
    const excludedEmails = new Set(excludeStudentEmails)
    for (const excludeStudentEmail of excludeStudentEmails) {
      const excludedUser = await usersService.findUserByIdOrEmail(excludeStudentEmail)
      if (excludedUser) {
        excludedUserIds.add(excludedUser._id.toString())
        if (excludedUser.email) {
          excludedEmails.add(excludedUser.email.toLowerCase())
        }
        console.log(`🚫 Excluding user ID: ${excludedUser._id.toString()} (${excludedUser.email || excludeStudentEmail})`)
      }
    }
    if (excludeStudentEmails.length > 0) {
      console.log('')
    }

    // Process each submission
    let successCount = 0
    let failureCount = 0
    let skippedCount = 0

    for (let i = 0; i < submissions.length; i++) {
      const submissionDoc = submissions[i]
      const submissionId = submissionDoc._id.toString()
      const studentId = submissionDoc.studentId

      // Skip excluded student by stored id or direct email.
      if (excludedUserIds.has(studentId) || excludedEmails.has(String(studentId).toLowerCase())) {
        console.log(`⏭️  [${i + 1}/${submissions.length}] Skipping excluded student: ${studentId}`)
        skippedCount++
        continue
      }

      console.log(`\n📧 [${i + 1}/${submissions.length}] Processing submission ${submissionId}`)
      console.log(`   Student ID: ${studentId}`)

      try {
        // Get user by studentId
        const user = await usersService.findUserByIdOrEmail(studentId)

        if (!user || !user.email) {
          console.error(`   ❌ Could not find user email for studentId: ${studentId}`)
          failureCount++
          continue
        }

        if (excludedUserIds.has(user._id.toString()) || excludedEmails.has(user.email.toLowerCase())) {
          console.log(`⏭️  [${i + 1}/${submissions.length}] Skipping excluded student: ${user.email}`)
          skippedCount++
          continue
        }

        console.log(`   📬 Sending to: ${user.email}`)
        const questions = await getRenderedQuestionsForStudent(homeworkSetId, studentId)
        console.log(`   📝 Found ${questions.length} rendered questions`)

        if (questions.length === 0) {
          console.error(`   ❌ No questions found for this homework set`)
          failureCount++
          continue
        }

        const unrenderedQuestion = questions.find(
          question => question.prompt.includes('{{') || question.instructions?.includes('{{')
        )
        if (unrenderedQuestion) {
          console.error(`   ❌ Question still has unresolved placeholders: ${unrenderedQuestion.id}`)
          failureCount++
          continue
        }

        // Convert submission document to Submission type
        const submission = {
          id: submissionId,
          homeworkSetId: submissionDoc.homeworkSetId,
          studentId: submissionDoc.studentId,
          attemptNumber: submissionDoc.attemptNumber || 0,
          answers: submissionDoc.answers || {},
          overallScore: submissionDoc.overallScore || 0,
          status: submissionDoc.status,
          submittedAt: submissionDoc.submittedAt,
          gradedAt: submissionDoc.gradedAt,
          studentTableData: submissionDoc.studentTableData,
          aiCommitment: submissionDoc.aiCommitment,
        }

        // Generate PDF
        const pdfBuffer = await generateSubmissionPdfWithFeedback({
          submission,
          questions,
          homework: homeworkSet,
          studentName: user.name,
          studentEmail: user.email,
        })
        console.log(`   ✅ PDF generated (${pdfBuffer.length} bytes)`)

        // Send email
        const homeworkTitle = homeworkSet.title || "שיעורי בית"
        const emailSent = await sendEmail({
          to: user.email,
          subject: `${homeworkTitle} הוגש בהצלחה - Michael SQL Assistant`,
          text: `${homeworkTitle} הוגש בהצלחה בקורס בסיסי נתונים.\n\nבקובץ המצורף מופיעים התשובות והציונים, וכן הערות לשאלות שבהן הופחתו נקודות.\nתודה על ההגשה!`,
          html: `
          <div dir="rtl" style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #10b981;">${homeworkTitle} הוגש בהצלחה</h2>
            <p>שלום${user.name ? ` ${user.name}` : ''},</p>
            <p>${homeworkTitle} הוגש בהצלחה בקורס בסיסי נתונים.</p>
            <p>ההגשה ננעלה ועפ״י תקנון שנקר, ואינה ניתנת לעריכה נוספת.</p>
            <p>הקובץ המצורף כולל את התשובות, את הציון לכל שאלה שנבדקה והערות לשאלות שבהן הופחתו נקודות.</p>
            <p>תודה על ההגשה!</p>
            <hr style="margin: 20px 0; border: none; border-top: 1px solid #e2e8f0;">
            <p style="font-size: 12px; color: #666;">Michael SQL Assistant Team</p>
          </div>
        `,
          attachments: [
            {
              filename: `submission-${submission.id}.pdf`,
              content: pdfBuffer,
              contentType: "application/pdf",
            },
          ],
        })

        if (emailSent) {
          console.log(`   ✅ Email sent successfully!`)
          successCount++
        } else {
          console.error(`   ❌ Failed to send email`)
          failureCount++
        }

        // Add small delay to avoid overwhelming SMTP server
        if (i < submissions.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000))
        }
      } catch (error: any) {
        console.error(`   ❌ Error processing submission: ${error.message}`)
        failureCount++
      }
    }

    // Summary
    console.log(`\n\n📊 Summary:`)
    console.log(`   ✅ Successfully sent: ${successCount}`)
    console.log(`   ❌ Failed: ${failureCount}`)
    console.log(`   ⏭️  Skipped: ${skippedCount}`)
    console.log(`   📋 Total processed: ${successCount + failureCount + skippedCount}/${submissions.length}`)

    if (failureCount > 0) {
      await client.close()
      process.exit(1)
    }

    await client.close()
    process.exit(0)
  } catch (error) {
    console.error('❌ Error:', error)
    process.exit(1)
  }
}

resendEmailsToAllSubmissionsWithFeedback().catch(console.error)
