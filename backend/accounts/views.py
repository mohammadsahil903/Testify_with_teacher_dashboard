import os
import pickle
import numpy as np
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from django.contrib.auth import authenticate
from django.conf import settings
from .models import User
from rest_framework_simplejwt.tokens import RefreshToken

# ── Helper: encode a single image file ────────────────────────────────────────
def encode_face_from_file(image_path):
    try:
        import face_recognition
        image = face_recognition.load_image_file(image_path)
        encodings = face_recognition.face_encodings(image)
        if encodings:
            return encodings[0]
    except Exception as e:
        print(f"Encoding error: {e}")
    return None

# ── Helper: save/update encodings.pkl ─────────────────────────────────────────
def update_encodings_pkl():
    """Rebuilds encodings.pkl from the entire dataset/ folder."""
    try:
        import face_recognition
        dataset_path = os.path.join(settings.BASE_DIR, 'dataset')
        encodings_path = os.path.join(settings.BASE_DIR, 'proctoring', 'encodings.pkl')

        known_encodings = []
        known_names = []

        if not os.path.exists(dataset_path):
            return

        for person_name in os.listdir(dataset_path):
            person_folder = os.path.join(dataset_path, person_name)
            if not os.path.isdir(person_folder):
                continue
            for img_name in os.listdir(person_folder):
                img_path = os.path.join(person_folder, img_name)
                enc = encode_face_from_file(img_path)
                if enc is not None:
                    known_encodings.append(enc)
                    known_names.append(person_name)

        with open(encodings_path, 'wb') as f:
            pickle.dump((known_encodings, known_names), f)

        print(f"encodings.pkl updated: {len(known_names)} faces")
    except Exception as e:
        print(f"Error updating encodings: {e}")


# ── REGISTER ──────────────────────────────────────────────────────────────────
@api_view(['POST'])
@permission_classes([AllowAny])
def register(request):
    email = request.data.get('email')
    password = request.data.get('password')
    role = request.data.get('role')
    first_name = request.data.get('first_name', '')
    last_name = request.data.get('last_name', '')

    if not email or not password or role not in ['teacher', 'student']:
        return Response({'error': 'Invalid data'}, status=400)

    if User.objects.filter(email=email).exists():
        return Response({'error': 'Email already exists'}, status=400)

    user = User.objects.create_user(
        email=email,
        password=password,
        role=role,
        first_name=first_name,
        last_name=last_name,
    )

    # ── If student: save face photos and encode them ───────────────────────────
    if role == 'student':
        face_images = request.FILES.getlist('face_images')

        if not face_images:
            # fallback: single profile_photo
            profile_photo = request.FILES.get('profile_photo')
            if profile_photo:
                face_images = [profile_photo]
                user.profile_photo = profile_photo
                user.save()

        if face_images:
            # Save face images to dataset/<email>/
            safe_name = email.replace('@', '_').replace('.', '_')
            person_folder = os.path.join(settings.BASE_DIR, 'dataset', safe_name)
            os.makedirs(person_folder, exist_ok=True)

            for i, img_file in enumerate(face_images):
                img_path = os.path.join(person_folder, f'{i}.jpg')
                with open(img_path, 'wb') as f:
                    for chunk in img_file.chunks():
                        f.write(chunk)

            # Save first image as profile photo too
            if not user.profile_photo and face_images:
                first_path = os.path.join(person_folder, '0.jpg')
                user.profile_photo = f'profile_photos/{safe_name}_0.jpg'
                user.save()

            # Rebuild encodings.pkl in background
            try:
                update_encodings_pkl()
            except Exception as e:
                print(f"Warning: Could not update encodings: {e}")

    return Response({'msg': 'User created successfully'}, status=201)


# ── LOGIN ─────────────────────────────────────────────────────────────────────
@api_view(['POST'])
@permission_classes([AllowAny])
def login(request):
    email = request.data.get('email')
    password = request.data.get('password')
    user = authenticate(email=email, password=password)
    if user:
        refresh = RefreshToken.for_user(user)
        return Response({
            'token': str(refresh.access_token),
            'role': user.role,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'email': user.email,
        })
    return Response({'error': 'Invalid credentials'}, status=401)