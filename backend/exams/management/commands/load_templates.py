import os
import json
from django.core.management.base import BaseCommand
from accounts.models import User
from exams.models import Exam, Question, Option

class Command(BaseCommand):
    help = 'Load real questions from data/ folder as exam templates'

    def handle(self, *args, **kwargs):
        # Get or create system teacher
        system_teacher, _ = User.objects.get_or_create(
            email="system@testify.com",
            defaults={
                "password": "dummy",
                "role": "teacher",
                "is_active": True,
            }
        )
        system_teacher.set_unusable_password()
        system_teacher.save()

        # Path to data folder
        data_dir = os.path.join(
            os.path.dirname(__file__), '..', '..', '..', 'data'
        )
        data_dir = os.path.abspath(data_dir)

        if not os.path.exists(data_dir):
            self.stdout.write(self.style.ERROR(f'data/ folder not found at: {data_dir}'))
            return

        json_files = [f for f in os.listdir(data_dir) if f.endswith('.json')]

        if not json_files:
            self.stdout.write(self.style.ERROR('No JSON files found in data/ folder'))
            return

        loaded = 0
        skipped = 0

        for filename in sorted(json_files):
            subject = filename.replace('.json', '')
            filepath = os.path.join(data_dir, filename)

            # Delete old dummy template if exists and replace with real one
            old = Exam.objects.filter(title=subject, is_template=True)
            if old.exists():
                # Check if it has dummy questions
                first_q = old.first().questions.first()
                if first_q and 'Sample question text' in first_q.text:
                    self.stdout.write(f'  Replacing dummy template: {subject}')
                    old.delete()
                else:
                    self.stdout.write(f'  Skipped (real questions already exist): {subject}')
                    skipped += 1
                    continue

            try:
                with open(filepath, 'r', encoding='utf-8') as f:
                    questions_data = json.load(f)

                exam = Exam.objects.create(
                    title=subject,
                    teacher=system_teacher,
                    duration=60,
                    is_template=True,
                )

                for q_data in questions_data:
                    question = Question.objects.create(
                        exam=exam,
                        text=q_data['text']
                    )
                    for i, opt_text in enumerate(q_data['options']):
                        Option.objects.create(
                            question=question,
                            text=opt_text,
                            is_correct=(i == q_data.get('correct', 0))
                        )

                self.stdout.write(self.style.SUCCESS(
                    f'  Loaded: {subject} ({len(questions_data)} questions)'
                ))
                loaded += 1

            except Exception as e:
                self.stdout.write(self.style.ERROR(f'  Error loading {filename}: {e}'))

        self.stdout.write('')
        self.stdout.write(self.style.SUCCESS(
            f'Done! Loaded: {loaded}, Skipped: {skipped}'
        ))