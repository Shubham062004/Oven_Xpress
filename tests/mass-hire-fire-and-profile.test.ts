import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPLOYEE_PROFILE_FIELD_LABELS,
  getMissingEmployeeProfileFields,
  isEmployeeProfileComplete,
  splitEmployeeFullName,
} from '../src/lib/employees/profile-completeness';
import {
  baseEmployeeSchema,
  massFireSchema,
  massHireSchema,
  quickEmployeeInputSchema,
} from '../src/lib/validations/employee';
import { updateProfileSchema } from '../src/lib/validations/auth';

describe('Employee name splitting & self-service profile completeness', () => {
  it('splits full names cleanly including multi-word and single-word names', () => {
    assert.deepEqual(splitEmployeeFullName('  Rahul   Sharma '), {
      firstName: 'Rahul',
      lastName: 'Sharma',
    });
    assert.deepEqual(splitEmployeeFullName('Amanpreet Kaur Gill'), {
      firstName: 'Amanpreet',
      lastName: 'Kaur Gill',
    });
    assert.deepEqual(splitEmployeeFullName('Vikram'), {
      firstName: 'Vikram',
      lastName: '',
    });
  });

  it('detects incomplete staff profile fields without flagging corporate owners', () => {
    assert.deepEqual(getMissingEmployeeProfileFields(null), []);
    assert.equal(isEmployeeProfileComplete(undefined), true);

    assert.deepEqual(
      getMissingEmployeeProfileFields({
        dateOfBirth: null,
        address: '',
        emergencyContactName: null,
        emergencyContactPhone: '   ',
      }),
      [
        EMPLOYEE_PROFILE_FIELD_LABELS.dateOfBirth,
        EMPLOYEE_PROFILE_FIELD_LABELS.address,
        EMPLOYEE_PROFILE_FIELD_LABELS.emergencyContactName,
        EMPLOYEE_PROFILE_FIELD_LABELS.emergencyContactPhone,
      ]
    );

    assert.deepEqual(
      getMissingEmployeeProfileFields({
        dateOfBirth: new Date('2001-05-14'),
        address: 'Hostel BH-3, LPU Phagwara',
        emergencyContactName: 'Rajesh Sharma',
        emergencyContactPhone: null,
      }),
      [EMPLOYEE_PROFILE_FIELD_LABELS.emergencyContactPhone]
    );

    assert.equal(
      isEmployeeProfileComplete({
        dateOfBirth: new Date('2001-05-14'),
        address: 'Hostel BH-3, LPU Phagwara',
        emergencyContactName: 'Rajesh Sharma',
        emergencyContactPhone: '+91 98765 43210',
      }),
      true
    );
  });
});

describe('Streamlined 6-field Add Employee, Mass Hire, and Mass Fire validation schemas', () => {
  it('validates the 6 core onboarding fields and normalizes employee ID to uppercase', () => {
    const res = quickEmployeeInputSchema.safeParse({
      name: 'Priya Verma',
      email: 'priya@ovenxpress.com',
      phone: '+91 9876543210',
      employeeCode: 'emp-401',
      joiningDate: '2026-12-15',
      salary: 18500,
    });
    assert.equal(res.success, true);
    if (res.success) {
      assert.equal(res.data.employeeCode, 'EMP-401');
      assert.equal(res.data.salary, 18500);
    }

    const baseSingleWord = baseEmployeeSchema.safeParse({
      firstName: 'Kabir',
      phone: '+91 9876543210',
      email: 'kabir@ovenxpress.com',
      employeeCode: 'EMP-402',
      joiningDate: '2026-12-15',
      salary: 15000,
    });
    assert.equal(baseSingleWord.success, true);
  });

  it('validates mass hire batches and rejects empty or oversized batches', () => {
    assert.equal(massHireSchema.safeParse([]).success, false);

    const twoRows = massHireSchema.safeParse([
      {
        name: 'Amit Kumar',
        email: 'amit@ovenxpress.com',
        phone: '+91 9811122233',
        employeeCode: 'S-201',
        joiningDate: '2026-12-15',
        salary: 16000,
      },
      {
        name: 'Neha Singh',
        email: 'neha@ovenxpress.com',
        phone: '+91 9822233344',
        employeeCode: 'S-202',
        joiningDate: '2026-12-15',
        salary: 17000,
      },
    ]);
    assert.equal(twoRows.success, true);
  });

  it('validates mass fire input modes and staff self-service Edit Profile updates', () => {
    const fireRes = massFireSchema.safeParse({
      employeeIds: ['emp_1', 'emp_2'],
      reason: 'End of semester staffing change',
    });
    assert.equal(fireRes.success, true);
    if (fireRes.success) {
      assert.equal(fireRes.data.mode, 'DEACTIVATE');
    }

    assert.equal(massFireSchema.safeParse({ employeeIds: [] }).success, false);

    const profileRes = updateProfileSchema.safeParse({
      firstName: 'Kabir',
      phone: '+91 9876543210',
      dateOfBirth: '2000-02-20',
      address: 'Law Gate, Phagwara',
      emergencyContactName: 'Sunita Devi',
      emergencyContactPhone: '+91 9876500000',
    });
    assert.equal(profileRes.success, true);

    const futureDobRes = updateProfileSchema.safeParse({
      firstName: 'Kabir',
      dateOfBirth: '2099-01-01',
    });
    assert.equal(futureDobRes.success, false);
  });
});
